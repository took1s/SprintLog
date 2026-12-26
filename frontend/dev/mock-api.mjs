// Mock-Backend für Frontend-Entwicklung und E2E-Tests - ohne .NET und ohne Datenbank.
// Bildet die echte API (Endpunkte, Statuscodes, ProblemDetails, Idempotenz) im Speicher nach.
//
//   npm run mock            -> http://localhost:5111 (leer)
//   npm run mock -- --demo  -> mit Demo-Nutzer "demo" / "demo-password" und 10 Wochen Trainingsdaten
//
// Der Übungskatalog wird direkt aus SprintLog.Api/Data/AppDbContext.cs gelesen (eine Quelle der Wahrheit).

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const wwwroot = join(root, 'SprintLog.Api', 'wwwroot');
const port = Number(process.env.PORT ?? 5111);
const demo = process.argv.includes('--demo');

// ---------- Seed aus dem C#-Code ----------
const seedSource = readFileSync(join(root, 'SprintLog.Api', 'Data', 'AppDbContext.cs'), 'utf8');
const idSet = (name) => new Set((seedSource.match(new RegExp(`${name} = new\\(\\) \\{([^}]*)\\}`))?.[1] ?? '').split(',').map((x) => Number(x.trim())).filter(Boolean));
const ASSISTED = idSet('AssistedSeedIds');
const PER_SIDE = idSet('PerSideSeedIds');
const seed = [...seedSource.matchAll(/Ex\((\d+), "([^"]+)", "([^"]+)", "([^"]+)"(?:, TrackingType\.(\w+))?\)/g)]
  .map(([, id, name, category, muscleGroup, trackingType]) => ({
    id: Number(id), name, category, muscleGroup, trackingType: trackingType ?? 'WeightReps', userId: null,
    isAssisted: ASSISTED.has(Number(id)), perSide: PER_SIDE.has(Number(id)),
  }));

// Plan-Vorlagen: dieselbe JSON-Datei wie die API (SprintLog.Api/Data/program-templates.json, eingebettete Ressource).
const PX_DEFAULTS = { repsMin: null, repsMax: null, distance: null, time: null, targetRpe: null, restSeconds: null, progressionStep: null, percentOf1Rm: null, note: null, weekSteps: [] };
const templates = JSON.parse(readFileSync(join(root, 'SprintLog.Api', 'Data', 'program-templates.json'), 'utf8')).map((t) => ({
  sources: [], category: 'Gym', cycleWeeks: null, deloadEvery: null, sessionsPerWeek: null, ...t,
  daysPerWeek: t.sessionsPerWeek ?? t.days.length,
  days: t.days.map((d) => ({ id: null, notes: null, ...d, exercises: d.exercises.map((x) => ({ ...PX_DEFAULTS, ...x })) })),
}));
// Gleiche Content-Security-Policy wie die echte API -> E2E-Tests finden CSP-Verstöße (Konsolenfehler).
const CSP = JSON.parse(readFileSync(join(root, 'SprintLog.Api', 'appsettings.json'), 'utf8')).Security.ContentSecurityPolicy;

const db = { users: [], wellness: [], goals: [], routines: [], planned: [], tests: [], daily: [], protein: [], exercises: [...seed], workouts: [], deleted: [], favorites: [], programs: [], refresh: [], codes: [], links: [], outbox: [], nextExerciseId: 1000, nextWorkoutId: 1, nextUserId: 1, nextProgramId: 1, nextDayId: 1, nextPxId: 1 };

/** Haken zusammenführen wie der Server (RoutineInput.MergeDone). */
function mergeDone(stored, body, perDay, created) {
  const count = (list, day) => list.filter((d) => d === day).length;
  const sent = body.doneDates ?? [];
  const changes = (!created && body.doneChanges) || [...new Set(sent)].map((day) => ({ day, from: 0, to: count(sent, day) }));
  let out = [...stored];
  for (const { day, from, to: wanted } of changes) {
    const now = count(out, day);
    const to = Math.min(wanted, perDay);
    const n = wanted > from ? Math.max(now, to) : wanted < from ? Math.min(now, to) : to;
    out = [...out.filter((d) => d !== day), ...Array(n).fill(day)];
  }
  return out.sort();
}

/** Wochentag-Bit wie im Backend (Montag = 1). */
const dayBit = (iso) => 1 << ((new Date(`${iso}T12:00:00`).getDay() + 6) % 7);

function programResponse(p) {
  return {
    ...p,
    days: p.days.map((d, i) => ({
      ...d, position: i,
      exercises: d.exercises.map((x, j) => {
        const ex = db.exercises.find((e) => e.id === x.exerciseId);
        return { ...x, position: j, exerciseName: ex?.name ?? '?', trackingType: ex?.trackingType ?? 'WeightReps', muscleGroup: ex?.muscleGroup ?? null };
      }),
    })),
  };
}
function newProgram(user, input, templateKey, activate) {
  if (activate) db.programs.filter((p) => p.userId === user.id).forEach((p) => { p.isActive = false; });
  const p = {
    id: db.nextProgramId++, userId: user.id, name: input.name, goal: input.goal, weeks: input.weeks, templateKey,
    cycleWeeks: input.cycleWeeks ?? null, deloadEvery: input.deloadEvery ?? null, trainingDays: 0, matchDays: 0, teamDays: 0,
    isActive: activate, startedAt: activate ? new Date().toISOString() : null, createdAt: new Date().toISOString(),
    days: input.days.map((d) => ({ id: db.nextDayId++, name: d.name, notes: d.notes ?? null, exercises: d.exercises.map((x) => ({ ...x, id: db.nextPxId++ })) })),
  };
  db.programs.push(p);
  return p;
}

// ---------- Helfer ----------
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const problem = (res, status, title, errors) => json(res, status, errors ? { title, status, errors } : { title, status });
const noContent = (res) => { res.writeHead(204); res.end(); };

// ---------- Auth wie in der echten API: Cookie-Sitzung für die Browser-App, Bearer-Token für API-Clients ----------
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const makeToken = (u, seconds = 7 * 86400) => `${b64url({ alg: 'none' })}.${b64url({ nameid: String(u.id), unique_name: u.username, ver: u.tokenVersion ?? 0, exp: Math.floor(Date.now() / 1000) + seconds })}.mock`;
const isBrowser = (req) => req.headers['x-requested-with'] === 'SprintLog';
const cookiesOf = (req) => Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, v.join('=')]));
const randomToken = () => randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { const c = Array.from({ length: 10 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join(''); return `${c.slice(0, 5)}-${c.slice(5)}`; };
const normalizeCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function userFromToken(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const u = db.users.find((x) => x.id === Number(payload.nameid));
    if (!u || (payload.ver ?? 0) !== (u.tokenVersion ?? 0) || payload.exp * 1000 < Date.now()) return null;
    return u;
  } catch { return null; }
}
function authUser(req) {
  const header = req.headers.authorization ?? '';
  if (header.startsWith('Bearer ')) return userFromToken(header.slice(7));
  const access = cookiesOf(req).sl_at;
  if (!access) return null;
  // CSRF: schreibende Requests mit Cookie nur mit dem App-Header
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isBrowser(req)) return null;
  return userFromToken(access);
}
function setSessionCookies(res, user, familyId = randomUUID()) {
  const refresh = randomToken();
  db.refresh.push({ token: refresh, userId: user.id, familyId, revokedAt: null, rotated: false });
  res.setHeader('Set-Cookie', [
    `sl_at=${makeToken(user, 15 * 60)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${15 * 60}`,
    `sl_rt=${refresh}; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}`,
  ]);
}
const clearSessionCookies = (res) => res.setHeader('Set-Cookie', ['sl_at=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0', 'sl_rt=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0']);
function signIn(req, res, status, user, extra = {}) {
  if (isBrowser(req)) { setSessionCookies(res, user); return json(res, status, { token: null, username: user.username, userId: user.id, ...extra }); }
  return json(res, status, { token: makeToken(user), username: user.username, userId: user.id, ...extra });
}
function regenerateCodes(user) {
  db.codes = db.codes.filter((c) => c.userId !== user.id);
  const codes = Array.from({ length: 10 }, newCode);
  codes.forEach((code) => db.codes.push({ userId: user.id, code: normalizeCode(code), usedAt: null }));
  return codes;
}
function setPassword(user, password) {
  user.password = password;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  db.refresh.filter((t) => t.userId === user.id).forEach((t) => { t.revokedAt ??= Date.now(); });
}
function sendMail(to, subject, param, token) {
  const link = `http://localhost:${port}/?${param}=${token}`;
  db.outbox.push({ to, subject, link, sentAt: new Date().toISOString() });
}
const visible = (userId) => db.exercises.filter((e) => e.userId === null || e.userId === userId);
const exerciseDto = (e) => ({ id: e.id, name: e.name, category: e.category, muscleGroup: e.muscleGroup, trackingType: e.trackingType, isCustom: e.userId !== null, isAssisted: !!e.isAssisted, perSide: !!e.perSide,
  description: e.description ?? null, byCoach: !!e.byCoach });
const CARDIO_KEYS = ['level', 'power', 'heartRate', 'cadence', 'calories'];
const NOTE_REASONS = ['pain', 'equipment', 'time', 'fatigue', 'other'];
const cleanNotes = (notes) => (notes ?? []).map((n) => ({ exerciseId: n.exerciseId, note: n.note?.trim() || null, skipped: !!n.skipped, reason: n.reason ?? null, pain: n.pain ?? null }));

function workoutResponse(w) {
  return {
    id: w.id, clientId: w.clientId, date: w.date, workoutType: w.workoutType, durationSeconds: w.durationSeconds,
    sessionRpe: w.sessionRpe ?? null, quality: w.quality ?? null, notes: w.notes ?? null, programDayId: w.programDayId ?? null, updatedAt: w.updatedAt,
    gym: w.gym ?? null, exerciseNotes: cleanNotes(w.exerciseNotes),
    match: w.workoutType === 'Match' ? {
      goals: w.match?.goals ?? null, assists: w.match?.assists ?? null, opponent: w.match?.opponent?.trim() || null, position: w.match?.position ?? null,
      teamGoals: w.match?.teamGoals ?? null, opponentGoals: w.match?.opponentGoals ?? null, wentWell: w.match?.wentWell?.trim() || null, toImprove: w.match?.toImprove?.trim() || null,
    } : null,
    team: w.workoutType === 'Team' ? { focus: w.team?.focus ?? null, participation: w.team?.participation ?? null } : null,
    health: w.health && Object.values(w.health).some((v) => v != null) ? w.health : null,
    sets: (w.sets ?? []).map((s, i) => {
      const ex = db.exercises.find((e) => e.id === s.exerciseId);
      return { exerciseId: s.exerciseId, exerciseName: ex?.name ?? '?', trackingType: ex?.trackingType ?? 'WeightReps', muscleGroup: ex?.muscleGroup ?? null, setNumber: i + 1, weight: s.weight ?? null, reps: s.reps ?? null, distance: s.distance ?? null, time: s.time ?? null, rpe: s.rpe ?? null, isWarmup: !!s.isWarmup, note: s.note?.trim() || null,
        ...Object.fromEntries(CARDIO_KEYS.map((k) => [k, s[k] ?? null])), isAssisted: !!ex?.isAssisted, perSide: !!ex?.perSide };
    }),
  };
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

function addUser(username, password) {
  const user = { id: db.nextUserId++, username, password, createdAt: new Date().toISOString(), consents: { health: null, ai: null } };
  db.users.push(user);
  return user;
}

function validateWorkout(user, body) {
  const errors = {};
  if (!['Gym', 'Football', 'Hybrid', 'Match', 'Team'].includes(body.workoutType)) errors.workoutType = ['Invalid workout type.'];
  // Spiel und Mannschaftstraining: ohne Sätze, aber Minuten + sRPE
  const isMatch = body.workoutType === 'Match' || body.workoutType === 'Team';
  if (!isMatch && (!Array.isArray(body.sets) || body.sets.length === 0)) errors.sets = ['Cannot save an empty workout.'];
  if (body.workoutType === 'Team' && body.sets?.length) errors.sets = ['Team training has no sets.'];
  if (isMatch && !(body.durationSeconds > 0)) errors.durationSeconds = ['Enter the minutes played.'];
  if (isMatch && !body.sessionRpe) errors.sessionRpe = ['Rate how hard the match was (1-10).'];
  if (body.team && body.workoutType !== 'Team') errors.team = ['Team details are only allowed for team training.'];
  (body.sets ?? []).forEach((s, i) => {
    if ([s.weight, s.reps, s.distance, s.time].some((v) => v != null && v < 0)) errors[`sets[${i}]`] = ['Metrics cannot be negative.'];
  });
  (body.sets ?? []).forEach((s, i) => {
    if (s.heartRate != null && (s.heartRate < 30 || s.heartRate > 250)) errors[`sets[${i}]`] = ['Heart rate must be between 30 and 250 bpm.'];
    if (s.power != null && (s.power < 0 || s.power > 3000)) errors[`sets[${i}]`] = ['Power must be between 0 and 3000 W.'];
    if (s.level != null && (s.level < 0 || s.level > 100)) errors[`sets[${i}]`] = ['Level must be between 0 and 100.'];
  });
  if (body.gym != null && String(body.gym).length > 40) errors.gym = ['Gym must not exceed 40 characters.'];
  (body.exerciseNotes ?? []).forEach((n, i) => {
    if (n.reason != null && !NOTE_REASONS.includes(n.reason)) errors[`exerciseNotes[${i}]`] = ['Unknown reason.'];
    if (n.pain != null && !(Number.isInteger(n.pain) && n.pain >= 0 && n.pain <= 10)) errors[`exerciseNotes[${i}]`] = ['Pain must be between 0 and 10.'];
    if (!n.skipped && n.reason == null && n.pain == null && !n.note?.trim()) errors[`exerciseNotes[${i}]`] = ['Empty exercise note.'];
  });
  const ids = visible(user.id).map((e) => e.id);
  const unknown = [...(body.sets ?? []), ...(body.exerciseNotes ?? [])].map((s) => s.exerciseId).filter((id) => !ids.includes(id));
  if (unknown.length) errors.sets = [`Unknown exercise id(s): ${unknown.join(', ')}.`];
  if (body.sessionRpe != null && (body.sessionRpe < 1 || body.sessionRpe > 10)) errors.sessionRpe = ['Session RPE must be between 1 and 10.'];
  if (body.quality != null && (body.quality < 1 || body.quality > 10)) errors.quality = ['Quality must be between 1 and 10.'];
  return Object.keys(errors).length ? errors : null;
}

function saveWorkout(user, body) {
  const errors = validateWorkout(user, body);
  if (errors) return { status: 400, errors };

  const clientId = body.clientId ?? body.ClientId ?? null;
  const existing = clientId && db.workouts.find((w) => w.userId === user.id && w.clientId === clientId);
  if (existing) return { status: 200, body: { workoutId: existing.id, duplicate: true, message: 'Workout already saved.' } };

  const w = {
    id: db.nextWorkoutId++, userId: user.id, clientId, workoutType: body.workoutType,
    date: body.date ? new Date(body.date).toISOString() : new Date().toISOString(),
    durationSeconds: body.durationSeconds ?? null, sessionRpe: body.sessionRpe ?? null, quality: body.quality ?? null,
    notes: body.notes?.trim() ? body.notes.trim() : null, programDayId: body.programDayId ?? null, sets: body.sets ?? [], match: body.match ?? null, team: body.team ?? null,
    gym: body.gym?.trim() || null, exerciseNotes: cleanNotes(body.exerciseNotes), health: body.health ?? null,
    updatedAt: new Date().toISOString(),
  };
  db.workouts.push(w);
  return { status: 201, body: { workoutId: w.id, duplicate: false, message: 'Workout saved.' } };
}

// ---------- Routing ----------
async function handleApi(req, res, url) {
  const path = url.pathname.replace(/\/$/, '');
  const method = req.method;
  const user = authUser(req);

  const findUser = (name) => db.users.find((x) => x.username.toLowerCase() === String(name ?? '').trim().toLowerCase());
  const tooShort = (pw) => !pw || pw.length < 8;

  if (method === 'POST' && (path === '/api/auth/register' || path === '/api/auth/login')) {
    const { username = '', password = '', healthConsent = null } = await readBody(req);
    if (path.endsWith('register')) {
      const errors = {};
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) errors.username = ["Username must be 3-32 characters: letters, digits, '_', '.', '-'."];
      if (password.length < 8) errors.password = ['Password must be at least 8 characters.'];
      if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
      if (findUser(username)) return problem(res, 409, 'Username is already taken.');
      const u = addUser(username.trim(), password);
      if (healthConsent) u.consents.health = { version: healthConsent, grantedAt: new Date().toISOString() };
      return signIn(req, res, 201, u, { recoveryCodes: regenerateCodes(u) });
    }
    const u = findUser(username);
    if (!u || u.password !== password) return problem(res, 401, 'Invalid username or password.');
    return signIn(req, res, 200, u);
  }
  if (method === 'GET' && path === '/api/auth/options') return json(res, 200, { emailEnabled: true });
  if (method === 'POST' && path === '/api/auth/refresh') {
    const rt = cookiesOf(req).sl_rt;
    if (isBrowser(req) && rt) {
      const t = db.refresh.find((x) => x.token === rt);
      if (!t) { clearSessionCookies(res); return problem(res, 401, 'Session expired. Please log in again.'); }
      if (t.revokedAt) {
        if (t.rotated && Date.now() - t.revokedAt < 30_000) return problem(res, 409, 'Session is being refreshed. Retry.');
        db.refresh.filter((x) => x.familyId === t.familyId).forEach((x) => { x.revokedAt ??= Date.now(); });
        clearSessionCookies(res);
        return problem(res, 401, 'Session expired. Please log in again.');
      }
      const u = db.users.find((x) => x.id === t.userId);
      if (!u) return problem(res, 401, 'Session expired. Please log in again.');
      Object.assign(t, { revokedAt: Date.now(), rotated: true });
      setSessionCookies(res, u, t.familyId);
      return json(res, 200, { token: null, username: u.username, userId: u.id });
    }
    if (!user) return problem(res, 401, 'Unauthorized');
    return signIn(req, res, 200, user);
  }
  if (method === 'POST' && path === '/api/auth/logout') {
    const rt = cookiesOf(req).sl_rt;
    const t = db.refresh.find((x) => x.token === rt);
    if (t) db.refresh.filter((x) => x.familyId === t.familyId).forEach((x) => { x.revokedAt ??= Date.now(); });
    clearSessionCookies(res);
    return noContent(res);
  }
  if (method === 'POST' && path === '/api/auth/recover') {
    const { username, code, newPassword } = await readBody(req);
    if (tooShort(newPassword)) return problem(res, 400, 'One or more validation errors occurred.', { newPassword: ['Password must be at least 8 characters.'] });
    const u = findUser(username);
    const entry = u && db.codes.find((c) => c.userId === u.id && c.code === normalizeCode(code) && !c.usedAt);
    if (!entry) return problem(res, 400, 'Username or recovery code is invalid.');
    entry.usedAt = Date.now();
    setPassword(u, newPassword);
    return signIn(req, res, 200, u);
  }
  if (method === 'POST' && path === '/api/auth/forgot-password') {
    const { login = '' } = await readBody(req);
    const l = login.trim().toLowerCase();
    const u = db.users.find((x) => x.emailVerified && (l.includes('@') ? x.email === l : x.username.toLowerCase() === l));
    if (u) {
      const token = randomToken();
      db.links.push({ token, userId: u.id, purpose: 'reset', usedAt: null });
      sendMail(u.email, 'Reset your SprintLog password', 'reset', token);
    }
    return json(res, 202, { message: 'If the account has a confirmed e-mail, a reset link is on its way.' });
  }
  if (method === 'POST' && path === '/api/auth/reset-password') {
    const { token, newPassword } = await readBody(req);
    if (tooShort(newPassword)) return problem(res, 400, 'One or more validation errors occurred.', { newPassword: ['Password must be at least 8 characters.'] });
    const link = db.links.find((x) => x.token === token && x.purpose === 'reset' && !x.usedAt);
    const u = link && db.users.find((x) => x.id === link.userId);
    if (!u) return problem(res, 400, 'This link is invalid or has expired. Request a new one.');
    link.usedAt = Date.now();
    setPassword(u, newPassword);
    return signIn(req, res, 200, u);
  }
  if (method === 'POST' && path === '/api/auth/email/verify') {
    const { token } = await readBody(req);
    const link = db.links.find((x) => x.token === token && x.purpose === 'verify' && !x.usedAt);
    const u = link && db.users.find((x) => x.id === link.userId && x.email === link.email);
    if (!u) return problem(res, 400, 'This link is invalid or has expired.');
    link.usedAt = Date.now();
    u.emailVerified = true;
    return json(res, 200, { email: u.email });
  }
  if (method === 'GET' && path === '/api/__test/outbox') return json(res, 200, db.outbox);
  // Wie im echten Backend anonym erreichbar (AllowAnonymous)
  if (method === 'GET' && path === '/api/config') return json(res, 200, { sentryDsn: null, environment: 'Mock', release: 'sprintlog@mock' });

  if (!user) return problem(res, 401, 'Unauthorized');

  if (method === 'GET' && path === '/api/auth/me') {
    return json(res, 200, {
      id: user.id, username: user.username, createdAt: user.createdAt, workoutCount: db.workouts.filter((w) => w.userId === user.id).length, customExerciseCount: 0,
      email: user.email ?? null, emailVerified: !!user.emailVerified, recoveryCodesRemaining: db.codes.filter((c) => c.userId === user.id && !c.usedAt).length,
    });
  }
  if (method === 'POST' && path === '/api/auth/logout-all') {
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    db.refresh.filter((t) => t.userId === user.id).forEach((t) => { t.revokedAt ??= Date.now(); });
    clearSessionCookies(res);
    return noContent(res);
  }
  if (method === 'POST' && path === '/api/auth/password') {
    const { currentPassword, newPassword } = await readBody(req);
    if (currentPassword !== user.password) return problem(res, 403, 'Current password is incorrect.');
    if (tooShort(newPassword)) return problem(res, 400, 'One or more validation errors occurred.', { newPassword: ['Password must be at least 8 characters.'] });
    setPassword(user, newPassword);
    return signIn(req, res, 200, user);
  }
  if (method === 'POST' && path === '/api/auth/recovery-codes') {
    const { password } = await readBody(req);
    if (password !== user.password) return problem(res, 403, 'Password is incorrect.');
    return json(res, 200, { codes: regenerateCodes(user) });
  }
  if (method === 'PUT' && path === '/api/auth/email') {
    const { email = '', password } = await readBody(req);
    if (password !== user.password) return problem(res, 403, 'Password is incorrect.');
    const e = email.trim().toLowerCase();
    if (!e) { Object.assign(user, { email: null, emailVerified: false }); return noContent(res); }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return problem(res, 400, 'One or more validation errors occurred.', { email: ['Enter a valid e-mail address.'] });
    if (db.users.some((x) => x.email === e && x.id !== user.id)) return problem(res, 409, 'This e-mail is already used by another account.');
    Object.assign(user, { email: e, emailVerified: false });
    const token = randomToken();
    db.links.push({ token, userId: user.id, purpose: 'verify', email: e, usedAt: null });
    sendMail(e, 'Confirm your e-mail for SprintLog', 'verify', token);
    return json(res, 202, { message: 'Check your inbox to confirm the address.' });
  }
  if (method === 'DELETE' && path === '/api/auth/account') {
    const { password } = await readBody(req);
    if (password !== user.password) return problem(res, 403, 'Password is incorrect.');
    db.workouts = db.workouts.filter((w) => w.userId !== user.id);
    db.favorites = db.favorites.filter((f) => f.userId !== user.id);
    db.exercises = db.exercises.filter((e) => e.userId !== user.id);
    db.users = db.users.filter((u) => u.id !== user.id);
    db.refresh = db.refresh.filter((t) => t.userId !== user.id);
    db.codes = db.codes.filter((c) => c.userId !== user.id);
    clearSessionCookies(res);
    return noContent(res);
  }

  if (method === 'GET' && path === '/api/exercises') return json(res, 200, visible(user.id).sort((a, b) => a.name.localeCompare(b.name)).map(exerciseDto));
  if (method === 'POST' && path === '/api/exercises') {
    const body = await readBody(req);
    const name = (body.name ?? '').trim();
    const errors = {};
    if (name.length < 2 || name.length > 60) errors.name = ['Name must be 2-60 characters.'];
    if (!['Gym', 'Football'].includes(body.category)) errors.category = ["Category must be 'Gym' or 'Football'."];
    if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
    if (visible(user.id).some((e) => e.name.toLowerCase() === name.toLowerCase())) return problem(res, 409, `An exercise named '${name}' already exists.`);
    const ex = { id: db.nextExerciseId++, name, category: body.category, muscleGroup: body.muscleGroup || 'Other', trackingType: body.trackingType ?? 'WeightReps', userId: user.id, isAssisted: !!body.isAssisted, perSide: !!body.perSide };
    db.exercises.push(ex);
    return json(res, 201, exerciseDto(ex));
  }
  let m = path.match(/^\/api\/exercises\/(\d+)$/);
  if (method === 'PATCH' && m) {
    const ex = db.exercises.find((e) => e.id === Number(m[1]) && e.userId === user.id);
    if (!ex) return problem(res, 404, 'Not Found');
    const body = await readBody(req);
    if (body.isAssisted === true && ex.trackingType !== 'WeightReps') return problem(res, 400, 'One or more validation errors occurred.', { isAssisted: ['Only weight exercises can be assisted.'] });
    if (typeof body.isAssisted === 'boolean') ex.isAssisted = body.isAssisted;
    if (typeof body.perSide === 'boolean') ex.perSide = body.perSide;
    return json(res, 200, exerciseDto(ex));
  }
  if (method === 'DELETE' && m) {
    const id = Number(m[1]);
    const ex = db.exercises.find((e) => e.id === id && e.userId === user.id);
    if (!ex) return problem(res, 404, 'Not Found');
    if (db.workouts.some((w) => w.sets.some((s) => s.exerciseId === id))) return problem(res, 409, 'Exercise is used in your history.');
    db.exercises = db.exercises.filter((e) => e !== ex);
    return noContent(res);
  }

  // ---- Wellness (pro Tag)
  if (method === 'GET' && path === '/api/wellness') {
    return json(res, 200, db.wellness.filter((w) => w.userId === user.id).sort((a, b) => b.date.localeCompare(a.date)).map(({ userId, ...rest }) => rest));
  }
  m = path.match(/^\/api\/wellness\/(\d{4}-\d{2}-\d{2})$/);
  if (m && method === 'PUT') {
    const body = await readBody(req);
    const bad = ['sleep', 'energy', 'soreness', 'mood'].filter((k) => !(body[k] >= 1 && body[k] <= 5));
    if (bad.length) return problem(res, 400, 'One or more validation errors occurred.', Object.fromEntries(bad.map((k) => [k, ['Values must be between 1 and 5.']])));
    const entry = { userId: user.id, date: m[1], sleep: body.sleep, energy: body.energy, soreness: body.soreness, mood: body.mood, sleepHours: body.sleepHours ?? null, note: body.note?.trim() || null, updatedAt: new Date().toISOString() };
    db.wellness = [...db.wellness.filter((w) => !(w.userId === user.id && w.date === m[1])), entry];
    const { userId, ...rest } = entry;
    return json(res, 200, rest);
  }
  if (m && method === 'DELETE') {
    const before = db.wellness.length;
    db.wellness = db.wellness.filter((w) => !(w.userId === user.id && w.date === m[1]));
    return before === db.wellness.length ? problem(res, 404, 'Not Found') : noContent(res);
  }

  // ---- Kraft-Ziele (pro Übung)
  // ---------- Sportler-Profil ----------
  if (method === 'PUT' && path === '/api/profile/athlete/sport') {
    const { sport } = await readBody(req);
    if (!['football', 'gym', 'home'].includes(sport)) return problem(res, 400, 'Validation failed', { sport: ['Unknown sport.'] });
    db.athlete ??= {};
    db.athlete[user.id] = { ...db.athlete[user.id], sport, updatedAt: new Date().toISOString() };
    return json(res, 200, db.athlete[user.id]);
  }
  if (path === '/api/profile/athlete') {
    db.athlete ??= {};
    const empty = { position: null, birthYear: null, heightCm: null, weightKg: null, level: null, goals: null, injuries: null, equipment: null, sessionMinutes: null, notes: null, updatedAt: null };
    if (method === 'GET') return json(res, 200, db.athlete[user.id] ?? empty);
    if (method === 'PUT') {
      const body = await readBody(req);
      const positions = ['goalkeeper', 'defender', 'fullback', 'midfielder', 'winger', 'striker'];
      if (body.position != null && !positions.includes(body.position)) return problem(res, 400, 'Validation failed', { position: ['Unknown position.'] });
      if (body.heightCm != null && (body.heightCm < 120 || body.heightCm > 230)) return problem(res, 400, 'Validation failed', { heightCm: ['Height must be 120-230 cm.'] });
      const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
      db.athlete[user.id] = { ...empty, ...body, level: clean(body.level), goals: clean(body.goals), injuries: clean(body.injuries), equipment: clean(body.equipment), notes: clean(body.notes), sport: db.athlete[user.id]?.sport ?? null, updatedAt: new Date().toISOString() };
      return json(res, 200, db.athlete[user.id]);
    }
  }

  // ---------- KI-Coach (wie /api/ai in der echten API, mit festen Antworten statt Claude) ----------
  // ---------- Gedächtnis des KI-Coachs (wie /api/ai/memory) ----------
  if (path === '/api/ai/memory' || path.startsWith('/api/ai/memory/')) {
    db.memory ??= [];
    db.nextMemoryId ??= 1;
    const CATS = ['injury', 'health', 'goal', 'schedule', 'preference', 'equipment', 'insight', 'other'];
    const own = () => db.memory.filter((m) => m.userId === user.id && (!m.expiresAt || new Date(m.expiresAt) > new Date()));
    const sorted = () => own().sort((a, b) => b.importance - a.importance || b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
    const out = ({ userId: _u, ...m }) => m;
    const idMatch = path.match(/^\/api\/ai\/memory\/(\d+)$/);
    if (method === 'GET' && path === '/api/ai/memory') return json(res, 200, sorted().map(out));
    if (method === 'DELETE' && path === '/api/ai/memory') { db.memory = db.memory.filter((m) => m.userId !== user.id); return noContent(res); }
    if ((method === 'POST' && path === '/api/ai/memory') || (method === 'PUT' && idMatch)) {
      const body = await readBody(req);
      const content = String(body.content ?? '').trim();
      const errors = {};
      if (content.length < 3 || content.length > 300) errors.content = ['Content must be 3-300 characters.'];
      if (!CATS.includes(body.category)) errors.category = ['Unknown category.'];
      if (body.importance != null && ![1, 2, 3].includes(body.importance)) errors.importance = ['Importance must be 1-3.'];
      if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
      const now = new Date().toISOString();
      if (idMatch) {
        const m = db.memory.find((x) => x.id === Number(idMatch[1]) && x.userId === user.id);
        if (!m) return problem(res, 404, 'Not Found');
        Object.assign(m, { content, category: body.category, importance: body.importance ?? m.importance, expiresAt: body.expiresAt ?? null, source: 'user', updatedAt: now });
        return json(res, 200, out(m));
      }
      const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const dup = own().find((m) => norm(m.content) === norm(content));
      if (!dup && own().length >= 60) return problem(res, 409, 'Memory is full.');
      const m = dup ?? { id: db.nextMemoryId++, userId: user.id, createdAt: now };
      Object.assign(m, { content, category: body.category, importance: body.importance ?? 2, source: 'user', expiresAt: body.expiresAt ?? null, updatedAt: now });
      if (!dup) db.memory.push(m);
      return json(res, 201, out(m));
    }
    if (method === 'DELETE' && idMatch) {
      const before = db.memory.length;
      db.memory = db.memory.filter((m) => !(m.id === Number(idMatch[1]) && m.userId === user.id));
      return db.memory.length === before ? problem(res, 404, 'Not Found') : noContent(res);
    }
    return problem(res, 404, 'Not Found');
  }

  // ---------- Einwilligungen (wie /api/profile/consents) ----------
  if (method === 'GET' && path === '/api/profile/consents') return json(res, 200, user.consents);
  const consentKind = /^\/api\/profile\/consents\/(health|ai)$/.exec(path)?.[1];
  if (method === 'PUT' && consentKind) {
    const { version, granted } = await readBody(req);
    user.consents[consentKind] = granted ? { version, grantedAt: new Date().toISOString() } : null;
    return json(res, 200, user.consents);
  }

  if (path.startsWith('/api/ai/')) {
    const limit = 60;
    const costs = { quick: 1, deep: 4, plan: 6, analysis: 6 };
    db.aiUsed ??= {};
    const used = db.aiUsed[user.id] ?? 0;
    const quota = () => json(res, 429, { title: 'ai_quota', status: 429, code: 'ai_quota' });
    if (method === 'GET' && path === '/api/ai/status') return json(res, 200, { enabled: process.env.MOCK_AI !== '0', remaining: Math.max(0, limit - used), dailyLimit: limit, costs });
    if (process.env.MOCK_AI === '0') return json(res, 503, { title: 'ai_disabled', status: 503, code: 'ai_disabled' });
    if (!user.consents.ai) return json(res, 403, { title: 'ai_consent', status: 403, code: 'ai_consent' });
    const body = await readBody(req);
    const profile = db.athlete?.[user.id];
    if (method === 'POST' && path === '/api/ai/ask') {
      const q = String(body.question ?? '').trim();
      const mode = body.mode === 'deep' ? 'deep' : 'quick';
      if (q.length < 2) return problem(res, 400, 'Validation failed', { question: ['Question must be 2-1000 characters.'] });
      if (used + costs[mode] > limit) return quota();
      if (q.toLowerCase().includes('budget empty')) return json(res, 503, { title: 'ai_budget', status: 503, code: 'ai_budget' });
      if (q.toLowerCase().includes('fail')) return json(res, 503, { title: 'ai_busy', status: 503, code: 'ai_busy' });
      db.aiUsed[user.id] = used + costs[mode];
      await new Promise((r) => setTimeout(r, 300));
      const ctx = String(body.context ?? '');
      const today = (ctx.match(/Today is a (\w+) day/) ?? [])[1] ?? 'unknown';
      const actions = [];
      const lower = q.toLowerCase();
      if (lower.includes('goal') || lower.includes('цель') || lower.includes('ziel')) {
        actions.push({ type: 'goal', exerciseId: 1, exerciseName: 'Bench Press', targetWeight: 95, targetReps: 3, targetDate: null, reason: 'Steady progress over the last weeks.' });
      }
      const active = db.programs.find((x) => x.userId === user.id && x.isActive);
      const wantsUpdate = /change|измени|поменяй|änder|anpass/.test(lower);
      if (wantsUpdate && active) {
        // Plan-Änderung wie propose_program_update: Tage behalten ihre id, ein Tag wird geändert, einer kommt dazu
        const days = active.days.map((d, i) => ({
          id: d.id, name: d.name, notes: d.notes,
          exercises: d.exercises.map(({ exerciseId, sets, repsMin, repsMax, distance, time, targetRpe, restSeconds, note }, j) =>
            ({ exerciseId, sets: i === 0 && j === 0 ? sets + 1 : sets, repsMin, repsMax, distance, time, targetRpe: i === 0 && j === 0 ? 8 : targetRpe, restSeconds, note }))
            .filter((_, j, all) => !(i === active.days.length - 1 && all.length > 1 && j === all.length - 1)),
        }));
        const extra = [47, 1].map((id) => visible(user.id).find((e) => e.id === id)).find(Boolean);
        if (extra) days.push({ id: null, name: 'Recovery', notes: null, exercises: [{ exerciseId: extra.id, sets: 2, ...(extra.trackingType === 'Duration' ? { time: 30 } : extra.trackingType === 'DistanceTime' ? { distance: 30 } : { repsMin: 8, repsMax: 10 }) }] });
        actions.push({ type: 'programUpdate', programId: active.id, programName: active.name, program: { name: active.name, goal: active.goal, weeks: active.weeks, days }, changes: ['Day 1: +1 set on the first exercise, RPE 8', 'New recovery day'] });
      } else if (lower.includes('plan') || lower.includes('план ') || lower.endsWith('план')) {
        const target = (e) => (e.trackingType === 'DistanceTime' ? { distance: 30 } : e.trackingType === 'Duration' ? { time: 40 } : { repsMin: 6, repsMax: 8 });
        const pool = [12, 50, 1, 47].map((id) => visible(user.id).find((e) => e.id === id)).filter(Boolean);
        actions.push({ type: 'program', summary: 'Two days around your match.', program: { name: 'Chat Plan', goal: 'Speed', weeks: 6, days: ['A', 'B'].map((n) => ({ id: null, name: `Day ${n}`, notes: null, exercises: pool.map((e) => ({ exerciseId: e.id, sets: 3, ...target(e) })) })) } });
      }
      let liveAnswer = '';
      // Im Training: wie propose_workout_change - besetztes Gerät tauschen, Ziel für die restlichen Sätze anpassen
      if (body.session) {
        let live = null;
        try { live = JSON.parse(body.session); } catch { /* nur Text */ }
        const first = live?.exercises?.find((e) => !e.done) ?? live?.exercises?.[0];
        if (first && /busy|besetzt|занят|replace|tausch|замен/.test(lower)) {
          const alt = [14, 110, 36].map((id) => visible(user.id).find((e) => e.id === id)).find((e) => e && e.id !== first.id);
          actions.push({ type: 'workout', changes: ['Machine busy -> similar movement'], operations: [
            { op: 'replace', exerciseId: first.id, name: first.name, withExerciseId: alt.id, withName: alt.name, trackingType: alt.trackingType, sets: 3, reps: 10, weight: 40 },
            { op: 'add', exerciseId: 47, name: 'Plank', trackingType: 'Duration', sets: 2, time: 45, note: 'Core finisher' },
          ] });
        } else if (first && /easy|легко|leicht|hard|тяжело|schwer/.test(lower)) {
          actions.push({ type: 'workout', changes: ['Adjust the remaining sets'], operations: [
            { op: 'adjust', exerciseId: first.id, name: first.name, trackingType: first.trackingType ?? 'WeightReps', sets: 2, reps: 8, weight: 62.5, targetRpe: 8 },
          ] });
        }
        liveAnswer = `Live workout: ${live?.exercises?.length ?? 0} exercises at ${live?.gym ?? 'unknown gym'}.`;
      }
      // Routinen wie propose_routine: "stretch"/"растяж"/"dehn" -> neue Dehnroutine; "rehab"/"реаб" -> bestehende Reha beenden/ändern
      if (/stretch|растяж|dehn|routine|рутин/.test(lower)) {
        const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
        actions.push({ type: 'routine', replacesId: null, routine: { title: 'Stretching after training', kind: 'mobility', days: 1 | 4 | 16, timesPerDay: 2, times: ['08:00', '20:00'], startDate: day(0), endDate: day(20), reason: 'Tight hips after sprints.',
          steps: [{ name: 'Hip flexor stretch', dose: '2 x 45 s per side' }, { name: 'Plank', dose: '3 x 30 s', exerciseId: 47 }, { name: 'Nordic Hamstring Curl', dose: '2 x 5', exerciseId: 50 }] } });
      } else if (/rehab|реаб/.test(lower)) {
        const r = db.routines.find((x) => x.userId === user.id && x.kind === 'rehab');
        if (r) actions.push({ type: 'routine', replacesId: r.clientId, routine: { title: r.title, kind: r.kind, days: r.days, startDate: r.startDate, endDate: r.startDate, reason: 'Pain-free for a week.', steps: r.steps } });
      }
      // Einheit planen wie propose_session: "session"/"тренировк"/"einheit" -> nächster freier Tag (kein Plan-Tag)
      if (/session|тренировк|einheit/.test(lower)) {
        // Schlägt der Mock in derselben Antwort einen Wochenplan vor (Frage enthält "week"), gilt dieser - wie auf dem Server
        const proposesWeek = lower.includes('week') || lower.includes('недел') || lower.includes('woche');
        const active = proposesWeek ? { trainingDays: 1 | 4 | 16, matchDays: 64 } : db.programs.find((p) => p.userId === user.id && p.isActive);
        const iso = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
        let n = 1;
        while (active && n < 14 && ((active.trainingDays | active.matchDays) & dayBit(iso(n)))) n++;
        actions.push({ type: 'session', replacesId: null, session: { date: iso(n), title: 'Speed & agility', category: 'Football', status: 'planned', notes: 'Fresh legs, full recovery between sprints.', reason: 'Extra speed work on a free day.',
          exercises: [{ exerciseId: 12, exerciseName: 'Sprints', sets: 6, distance: 30 }, { exerciseId: 50, exerciseName: 'Nordic Hamstring Curl', sets: 2, repsMin: 5, repsMax: 5 }] } });
      }
      // Ersatz für den heutigen Plan-Tag wie propose_session mit replacesPlanDay: "replace"/"замен"/"ersetz"
      if (/replace|замен|ersetz/.test(lower)) {
        const active = db.programs.find((p) => p.userId === user.id && p.isActive);
        const d = new Date();
        const todayIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (active && (active.trainingDays & dayBit(todayIso))) {
          actions.push({ type: 'session', replacesId: null, session: { date: todayIso, title: 'Lighter legs', category: 'Gym', status: 'planned', replacesPlan: true, planDayName: active.days?.[0]?.name ?? null,
            notes: null, reason: 'Hamstring tight - same slot, less load.', exercises: [{ exerciseId: 50, exerciseName: 'Nordic Hamstring Curl', sets: 2, repsMin: 4, repsMax: 4 }] } });
        }
      }
      if (lower.includes('week') || lower.includes('недел') || lower.includes('woche')) {
        actions.push({ type: 'schedule', trainingDays: 1 | 4 | 16, matchDays: 64, reason: 'Rest before and after the match.' });
      }
      let answer = `Mock coach (${body.locale}, ${mode}): today is a ${today} day.\n- Position: ${profile?.position ?? 'unknown'}.\n- History: ${(body.history ?? []).length} messages.`;
      if (liveAnswer) answer = `${liveAnswer}\n${answer}`;
      // Gedächtnis wie das Werkzeug "remember": "Remember that ..." / "Запомни, что ..." / "Merk dir, dass ..."
      const memoryChanges = [];
      const rem = q.match(/^(?:remember(?: that)?|запомни(?:,? что)?|merk dir(?:,? dass)?)\s*[:,]?\s*(.+)$/i);
      if (rem) {
        db.memory ??= [];
        db.nextMemoryId ??= 1;
        const content = rem[1].trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 300);
        const category = /sunday|воскрес|sonntag|monday|понедел|montag/i.test(content) ? 'schedule' : /knee|колен|knie|pain|боль|schmerz/i.test(content) ? 'injury' : 'other';
        const now = new Date().toISOString();
        const m = { id: db.nextMemoryId++, userId: user.id, content, category, importance: category === 'injury' ? 3 : 2, source: 'ai', createdAt: now, updatedAt: now, expiresAt: null };
        db.memory.push(m);
        memoryChanges.push({ action: 'saved', id: m.id, category, content });
        answer += '\n- Noted.';
      }
      // Eigene Übung wie create_exercise: "copenhagen" -> neue Übung (einmal; danach wird die vorhandene genutzt)
      const exercisesAdded = [];
      if (/copenhagen|копенгаген/.test(lower)) {
        const name = 'Copenhagen Plank Long Lever';
        let ex = db.exercises.find((e) => e.name === name && e.userId === user.id);
        if (!ex) {
          ex = { id: Math.max(...db.exercises.map((e) => e.id)) + 1, name, category: 'Gym', muscleGroup: 'Core', trackingType: 'Duration', userId: user.id, perSide: true, byCoach: true,
            description: 'Side plank, top leg on a bench, bottom leg free. Hips high and in line - do not tilt forward. Start with 2 x 15 s per side.' };
          db.exercises.push(ex);
          exercisesAdded.push(exerciseDto(ex));
          answer += '\n- Added Copenhagen Plank Long Lever.';
        }
      }
      const memoryCount = (db.memory ?? []).filter((m) => m.userId === user.id).length;
      answer += `\n- Memory: ${memoryCount} entries.`;
      // Lange, gegliederte Antwort wie vom echten Modell (Lesbarkeit, Screenshots)
      if (/long|подробн|ausführlich/.test(lower)) {
        answer += '\n\nLoad this week:\n- ACWR 1.12 (rolling), 1.08 (EWMA) - in the 0.8-1.3 range\n- Monotony 1.4 - fine\n\nPlan for today:\n1. Warm-up 15 min, A-skips, strides\n2. Sprints 6x30 m at >95 %, 2-3 min rest\n3. Nordic curls 3x5, slow eccentric\n\nRecovery: 8+ h sleep, 1.6-2.2 g/kg protein, carbs the evening before the match. **End of answer.**';
      }
      return json(res, 200, { answer, remaining: limit - used - costs[mode], actions, memory: memoryChanges, exercises: exercisesAdded });
    }
    if (method === 'POST' && path === '/api/ai/plan') {
      if (used + costs.plan > limit) return quota();
      db.aiUsed[user.id] = used + costs.plan;
      await new Promise((r) => setTimeout(r, 300));
      const n = Math.min(6, Math.max(1, Number(body.answers?.daysPerWeek) || 3));
      const pick = (id) => visible(user.id).find((e) => e.id === id);
      const pool = [12, 50, 1, 47, 34].map(pick).filter(Boolean);
      const target = (e) => (e.trackingType === 'DistanceTime' ? { distance: 30 } : e.trackingType === 'Duration' ? { time: 40 } : { repsMin: 6, repsMax: 8 });
      const days = Array.from({ length: n }, (_, i) => ({ id: null, name: `AI ${String.fromCharCode(65 + i)}`, notes: null, exercises: pool.slice(0, 4).map((e) => ({ exerciseId: e.id, sets: 3, ...target(e) })) }));
      return json(res, 200, { program: { name: 'AI Football Plan', goal: 'Speed', weeks: 6, days }, summary: `Built for ${n} days around your match.${body.notes ? ` Notes: ${String(body.notes).slice(0, 60)}` : ''}`, remaining: limit - used - costs.plan });
    }
    // Plan übersetzen wie POST /api/ai/translate-program/{id}: Deutsch bekommt "(DE)" angehängt, Englisch/Russisch unverändert
    const tm = path.match(/^\/api\/ai\/translate-program\/(\d+)$/);
    if (method === 'POST' && tm) {
      const p = db.programs.find((x) => x.userId === user.id && x.id === Number(tm[1]));
      if (!p) return problem(res, 404, 'Not Found');
      if (used + costs.quick > limit) return quota();
      db.aiUsed[user.id] = used + costs.quick;
      const texts = [p.name, ...p.days.flatMap((d) => [d.name, d.notes, ...d.exercises.map((x) => x.note)])].filter(Boolean);
      p.translations = Object.fromEntries(texts.map((x) => [x, { en: x, de: `${x} (DE)`, ru: x }]));
      return json(res, 200, { program: programResponse(p), remaining: limit - used - costs.quick });
    }
    if (method === 'POST' && path === '/api/ai/analysis') {
      if (used + costs.analysis > limit) return quota();
      db.aiUsed[user.id] = used + costs.analysis;
      await new Promise((r) => setTimeout(r, 300));
      const week = body.period === 'week';
      const sessions = db.workouts.filter((w) => w.userId === user.id).length;
      return json(res, 200, {
        report: {
          headline: week ? 'Solid week, sprint volume too low.' : 'Strength is rising, recovery needs attention.',
          summary: `${sessions} sessions logged. Load is in the optimal range, sleep dropped below 7 h on 3 days.`,
          sections: [
            { area: 'load', title: 'Load', status: 'good', points: ['Acute:chronic 1.08 - optimal range', '3 sessions per week on average'] },
            { area: 'strength', title: 'Strength', status: 'good', points: ['Bench press e1RM +6% in 6 weeks'] },
            { area: 'speed', title: 'Speed', status: 'watch', points: ['Only 1 sprint session in 2 weeks'] },
            { area: 'recovery', title: 'Recovery', status: 'risk', points: ['Sleep under 7 h on 3 of 7 days', 'Muscle soreness 2/5 after matches'] },
          ],
          recommendations: [
            { title: 'Sprint twice a week', why: 'Max speed needs exposure.', action: 'Tue + Thu: 6x30 m, full rest' },
            { title: 'Sleep 8 h before matches', why: 'Recovery is the main risk.', action: 'Lights out by 23:00 Fri + Sat' },
          ],
          nextWeekFocus: 'Two sprint sessions and 8 h sleep before the match.',
        },
        generatedAt: new Date().toISOString(),
        remaining: limit - used - costs.analysis,
      });
    }
    return problem(res, 404, 'Not Found');
  }

  if (method === 'GET' && path === '/api/planned') return json(res, 200, db.planned.filter((p) => p.userId === user.id).map(({ userId, ...rest }) => rest).sort((a, b) => a.date.localeCompare(b.date)));
  m = path.match(/^\/api\/planned\/([^/]+)$/);
  if (m && method === 'PUT') {
    const body = await readBody(req);
    const errors = {};
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(m[1])) errors.clientId = ['Invalid id.'];
    if (!String(body.title ?? '').trim() || String(body.title).trim().length > 60) errors.title = ['Title is required (max 60 characters).'];
    if (!['Gym', 'Football'].includes(body.category)) errors.category = ['Unknown category.'];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date ?? ''))) errors.date = ['Date is out of range.'];
    if (body.status && !['planned', 'done', 'skipped'].includes(body.status)) errors.status = ['Unknown status.'];
    if (!Array.isArray(body.exercises) || !body.exercises.length || body.exercises.some((x) => !db.exercises.some((e) => e.id === x.exerciseId) || !(x.sets >= 1 && x.sets <= 20))) errors.exercises = ['Add 1 to 15 exercises.'];
    if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
    const old = db.planned.find((p) => p.userId === user.id && p.clientId === m[1]);
    const status = body.status ?? old?.status ?? 'planned';
    const replacesPlan = body.replacesPlan ?? old?.replacesPlan ?? false;
    if (status === 'planned' && (!old || old.date !== body.date || (replacesPlan && !old.replacesPlan))) {
      const active = db.programs.find((p) => p.userId === user.id && p.isActive);
      const b = dayBit(body.date);
      // Wie der Server: nur der Spieltag blockiert, Trainingstag = Doppeltag oder Ersatz
      if (active && (active.matchDays & b)) return json(res, 409, { title: 'plan_conflict', code: 'plan_conflict', kind: 'match' });
      if (replacesPlan && !(active && (active.trainingDays & b))) return problem(res, 400, 'Validation failed', { replacesPlan: ['Only a training day of the active plan can be replaced.'] });
    }
    const now = new Date().toISOString();
    const planned = {
      userId: user.id, clientId: m[1], date: body.date, title: body.title.trim(), category: body.category, notes: body.notes?.trim() || null,
      source: old?.source ?? body.source ?? 'user', status, replacesPlan, workoutClientId: status === 'done' ? body.workoutClientId ?? old?.workoutClientId ?? null : null,
      exercises: body.exercises.map((x) => ({ exerciseId: x.exerciseId, sets: x.sets, repsMin: x.repsMin ?? null, repsMax: x.repsMax ?? null, weight: x.weight ?? null, distance: x.distance ?? null, time: x.time ?? null, targetRpe: x.targetRpe ?? null, note: x.note ?? null })),
      createdAt: old?.createdAt ?? now, updatedAt: now,
    };
    db.planned = [...db.planned.filter((p) => p !== old), planned];
    const { userId, ...rest } = planned;
    return json(res, 200, rest);
  }
  if (m && method === 'DELETE') {
    db.planned = db.planned.filter((p) => !(p.userId === user.id && p.clientId === m[1]));
    return noContent(res);
  }

  // Leistungstests (wie FitnessTests auf dem Server)
  const RANGES = { sprint10: [1.2, 4], sprint30: [3, 8], cmj: [5, 90], agility: [3.5, 8], yoyo: [40, 4000], ift: [8, 26] };
  if (method === 'GET' && path === '/api/fitness-tests') return json(res, 200, db.tests.filter((t) => t.userId === user.id).map(({ userId, ...rest }) => rest).sort((a, b) => a.day.localeCompare(b.day)));
  if ((m = path.match(/^\/api\/fitness-tests\/([A-Za-z0-9_-]{8,64})$/)) && method === 'PUT') {
    const body = await readBody(req);
    const r = RANGES[body.test];
    if (!r) return problem(res, 400, 'Validation failed', { test: ['Unknown test.'] });
    if (!(body.value >= r[0] && body.value <= r[1])) return problem(res, 400, 'Validation failed', { value: ['Value is out of range for this test.'] });
    const t = { userId: user.id, clientId: m[1], day: body.day, test: body.test, value: Math.round(body.value * 100) / 100, notes: body.notes?.trim() || null, updatedAt: new Date().toISOString() };
    db.tests = [...db.tests.filter((x) => !(x.userId === user.id && x.clientId === m[1])), t];
    const { userId, ...rest } = t;
    return json(res, 200, rest);
  }
  if ((m = path.match(/^\/api\/fitness-tests\/([A-Za-z0-9_-]{8,64})$/)) && method === 'DELETE') {
    db.tests = db.tests.filter((x) => !(x.userId === user.id && x.clientId === m[1]));
    res.writeHead(204); return res.end();
  }
  // Tageswerte (Gewicht, Eiweiß, Apple Health)
  if (method === 'GET' && path === '/api/daily') return json(res, 200, db.daily.filter((d) => d.userId === user.id).map(({ userId, ...rest }) => rest).sort((a, b) => a.day.localeCompare(b.day)));
  if ((m = path.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/)) && method === 'PUT') {
    const body = await readBody(req);
    if (body.weightKg != null && (body.weightKg < 30 || body.weightKg > 250)) return problem(res, 400, 'Validation failed', { weightKg: ['Weight must be between 30 and 250 kg.'] });
    const fields = ['weightKg', 'proteinG', 'sleepMinutes', 'restingHr', 'hrv', 'steps'];
    // Wie der Server: nur die gemeldeten Felder ersetzen (ohne changed, ältere App: alle)
    const old = db.daily.find((d) => d.userId === user.id && d.day === m[1]);
    if (body.changed) for (const f of fields) if (!body.changed.includes(f)) body[f] = old?.[f] ?? null;
    db.daily = db.daily.filter((d) => d !== old);
    if (fields.every((f) => body[f] == null)) { res.writeHead(204); return res.end(); }
    const d = { userId: user.id, day: m[1], ...Object.fromEntries(fields.map((f) => [f, body[f] ?? null])), updatedAt: new Date().toISOString() };
    db.daily.push(d);
    const { userId, ...rest } = d;
    return json(res, 200, rest);
  }
  if (method === 'GET' && path === '/api/protein') return json(res, 200, db.protein.filter((p) => p.userId === user.id).map(({ userId, ...rest }) => rest));
  if ((m = path.match(/^\/api\/protein\/([A-Za-z0-9_-]{8,64})$/))) {
    const own = (p) => p.userId === user.id && p.clientId === m[1];
    if (method === 'DELETE') { db.protein = db.protein.filter((p) => !own(p)); res.writeHead(204); return res.end(); }
    if (method === 'PUT') {
      const { day, grams, food = null, time = null } = await readBody(req);
      if (!Number.isInteger(grams) || grams < 1 || grams > 600) return problem(res, 400, 'Validation failed', { grams: ['Protein must be between 1 and 600 g.'] });
      const entry = { clientId: m[1], day, grams, food, time, updatedAt: new Date().toISOString() };
      const i = db.protein.findIndex(own);
      if (i < 0) db.protein.push({ userId: user.id, ...entry }); else db.protein[i] = { userId: user.id, ...entry };
      return json(res, 200, entry);
    }
  }
  if ((m = path.match(/^\/api\/workouts\/(\d+)\/health$/)) && method === 'PUT') {
    const w = db.workouts.find((x) => x.userId === user.id && x.id === Number(m[1]));
    if (!w) return problem(res, 404, 'Not Found');
    w.health = await readBody(req);
    w.updatedAt = new Date().toISOString();
    res.writeHead(204); return res.end();
  }
  if (method === 'GET' && path === '/api/routines') return json(res, 200, db.routines.filter((r) => r.userId === user.id).map(({ userId, ...rest }) => rest));
  m = path.match(/^\/api\/routines\/([^/]+)$/);
  if (m && method === 'PUT') {
    const body = await readBody(req);
    const errors = {};
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(m[1])) errors.clientId = ['Invalid id.'];
    if (!String(body.title ?? '').trim() || String(body.title).trim().length > 60) errors.title = ['Title is required (max 60 characters).'];
    if (!['mobility', 'rehab', 'prevention', 'activation', 'recovery', 'other'].includes(body.kind)) errors.kind = ['Unknown kind.'];
    if (!(body.days >= 1 && body.days <= 127)) errors.days = ['Pick at least one weekday.'];
    if (body.endDate && body.endDate < body.startDate) errors.endDate = ['End date must be after the start.'];
    if (!Array.isArray(body.steps) || !body.steps.length || body.steps.some((x) => !String(x?.name ?? '').trim())) errors.steps = ['Add 1 to 12 steps.'];
    const isTime = (x) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
    if (Array.isArray(body.times) && (body.times.length > 6 || body.times.some((x) => !isTime(x)))) errors.times = ['Times must be HH:mm, at most one per round.'];
    if (Array.isArray(body.pain) && body.pain.some((x) => !(x?.level >= 0 && x.level <= 10))) errors.pain = ['Pain is 0 to 10 and not in the future.'];
    if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
    const now = new Date().toISOString();
    const old = db.routines.find((r) => r.userId === user.id && r.clientId === m[1]);
    // Nur abgehakt (contentChanged = false): Texte, Tage und Zeiten bleiben wie gespeichert
    if (old && body.contentChanged === false) for (const k of ['title', 'kind', 'days', 'startDate', 'endDate', 'reason', 'steps', 'timesPerDay', 'times']) body[k] = old[k];
    const perDay = Math.max(1, Math.min(6, body.timesPerDay ?? 1));
    // Wie der Server: Zeiten sortiert/eindeutig/gekürzt; fehlen times/pain (ältere App), bleibt das Gespeicherte
    const times = [...new Set((body.times ?? old?.times ?? []).filter(isTime))].sort().slice(0, perDay);
    const painMap = new Map((old?.pain ?? []).map((x) => [x.day, x.level]));
    for (const { day, level } of (old && body.painChanges) || (body.pain ?? [])) if (level == null) painMap.delete(day); else painMap.set(day, level);
    const pain = [...painMap].map(([day, level]) => ({ day, level })).sort((a, b) => a.day.localeCompare(b.day));
    const routine = {
      userId: user.id, clientId: m[1], title: body.title.trim(), kind: body.kind, days: body.days, startDate: body.startDate, endDate: body.endDate ?? null,
      reason: body.reason?.trim() || null, source: old?.source ?? body.source ?? 'user',
      steps: body.steps.map((x) => ({ name: x.name.trim(), dose: x.dose?.trim() || null, exerciseId: db.exercises.some((e) => e.id === x.exerciseId) ? x.exerciseId : null })),
      timesPerDay: perDay, times, pain,
      doneDates: mergeDone(old?.doneDates ?? [], body, perDay, !old), createdAt: old?.createdAt ?? now, updatedAt: now,
    };
    db.routines = [...db.routines.filter((r) => r !== old), routine];
    const { userId, ...rest } = routine;
    return json(res, 200, rest);
  }
  if (m && method === 'DELETE') {
    db.routines = db.routines.filter((r) => !(r.userId === user.id && r.clientId === m[1]));
    return noContent(res);
  }

  if (method === 'GET' && path === '/api/goals') return json(res, 200, db.goals.filter((g) => g.userId === user.id).map(({ userId, ...rest }) => rest));
  m = path.match(/^\/api\/goals\/(\d+)$/);
  if (m && method === 'PUT') {
    const body = await readBody(req);
    const errors = {};
    if (!(body.targetWeight > 0 && body.targetWeight <= 1000)) errors.targetWeight = ['Target weight must be between 0 and 1000 kg.'];
    if (!(body.targetReps >= 1 && body.targetReps <= 12)) errors.targetReps = ['Target reps must be between 1 and 12.'];
    if (body.increment != null && !(body.increment >= 0.25 && body.increment <= 20)) errors.increment = ['Increment must be between 0.25 and 20 kg.'];
    if (Object.keys(errors).length) return problem(res, 400, 'One or more validation errors occurred.', errors);
    const exerciseId = Number(m[1]);
    if (!db.exercises.some((e) => e.id === exerciseId)) return problem(res, 404, 'Not Found');
    const now = new Date().toISOString();
    const old = db.goals.find((g) => g.userId === user.id && g.exerciseId === exerciseId);
    const goal = { userId: user.id, exerciseId, targetWeight: body.targetWeight, targetReps: body.targetReps, increment: body.increment ?? 2.5, startE1RM: body.startE1RM ?? null, targetDate: body.targetDate ?? null, createdAt: old?.createdAt ?? now, updatedAt: now, achievedAt: body.achievedAt ?? null };
    db.goals = [...db.goals.filter((g) => g !== old), goal];
    const { userId, ...rest } = goal;
    return json(res, 200, rest);
  }
  if (m && method === 'DELETE') {
    db.goals = db.goals.filter((g) => !(g.userId === user.id && g.exerciseId === Number(m[1])));
    return noContent(res);
  }

  if (method === 'GET' && path === '/api/favorites') return json(res, 200, db.favorites.filter((f) => f.userId === user.id).map((f) => f.exerciseId));
  m = path.match(/^\/api\/favorites\/(\d+)$/);
  if (m && method === 'POST') {
    const id = Number(m[1]);
    if (!visible(user.id).some((e) => e.id === id)) return problem(res, 404, 'Not Found');
    if (!db.favorites.some((f) => f.userId === user.id && f.exerciseId === id)) db.favorites.push({ userId: user.id, exerciseId: id });
    return noContent(res);
  }
  if (m && method === 'DELETE') {
    db.favorites = db.favorites.filter((f) => !(f.userId === user.id && f.exerciseId === Number(m[1])));
    return noContent(res);
  }

  if (method === 'POST' && (path === '/api/workouts' || path === '/api/workouts/save')) {
    const result = saveWorkout(user, await readBody(req));
    return result.errors ? problem(res, 400, 'One or more validation errors occurred.', result.errors) : json(res, result.status, result.body);
  }
  if (method === 'GET' && path === '/api/workouts/history') {
    return json(res, 200, db.workouts.filter((w) => w.userId === user.id).sort((a, b) => b.date.localeCompare(a.date)).map(workoutResponse));
  }
  if (method === 'GET' && path === '/api/workouts/changes') {
    // Vereinfachter Delta-Sync (ohne Seiten): wie die API mit 2 min Überlappung im Token.
    const since = url.searchParams.get('since');
    const own = db.workouts.filter((w) => w.userId === user.id && (!since || w.updatedAt > new Date(since).toISOString()));
    const deletedIds = since ? db.deleted.filter((d) => d.userId === user.id && d.deletedAt > new Date(since).toISOString()).map((d) => d.id) : [];
    return json(res, 200, {
      workouts: own.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id - b.id).map(workoutResponse),
      deletedIds, nextCursor: null, syncToken: new Date(Date.now() - 120_000).toISOString(),
    });
  }
  m = path.match(/^\/api\/workouts\/(\d+)$/);
  if (m && method === 'PUT') {
    const w = db.workouts.find((x) => x.id === Number(m[1]) && x.userId === user.id);
    if (!w) return problem(res, 404, 'Not Found');
    const body = await readBody(req);
    const errors = validateWorkout(user, body);
    if (errors) return problem(res, 400, 'One or more validation errors occurred.', errors);
    Object.assign(w, {
      workoutType: body.workoutType, date: body.date ? new Date(body.date).toISOString() : w.date,
      durationSeconds: body.durationSeconds ?? null, sessionRpe: body.sessionRpe ?? null, quality: body.quality ?? null,
      notes: body.notes?.trim() ? body.notes.trim() : null, programDayId: body.programDayId ?? null, sets: body.sets ?? [], match: body.match ?? null, team: body.team ?? null,
      gym: body.gym?.trim() || null, exerciseNotes: cleanNotes(body.exerciseNotes), health: body.health ?? w.health ?? null,
      updatedAt: new Date().toISOString(),
    });
    return json(res, 200, workoutResponse(w));
  }
  if (m && method === 'DELETE') {
    const before = db.workouts.length;
    db.workouts = db.workouts.filter((w) => !(w.id === Number(m[1]) && w.userId === user.id));
    if (db.workouts.length === before) return problem(res, 404, 'Not Found');
    db.deleted.push({ userId: user.id, id: Number(m[1]), deletedAt: new Date().toISOString() });
    return noContent(res);
  }

  // ---- Trainingspläne ----
  if (method === 'GET' && path === '/api/programs/templates') return json(res, 200, templates);
  if (method === 'GET' && path === '/api/programs') {
    return json(res, 200, db.programs.filter((p) => p.userId === user.id).sort((a, b) => b.isActive - a.isActive || b.id - a.id).map(programResponse));
  }
  m = path.match(/^\/api\/programs\/templates\/([\w-]+)$/);
  if (m && method === 'POST') {
    const t = templates.find((x) => x.key === m[1]);
    if (!t) return problem(res, 404, 'Not Found');
    return json(res, 201, programResponse(newProgram(user, t, t.key, true)));
  }
  if (method === 'POST' && path === '/api/programs') {
    const body = await readBody(req);
    if (!body.name || body.name.trim().length < 2) return problem(res, 400, 'One or more validation errors occurred.', { name: ['Name must be 2-60 characters.'] });
    const hasActive = db.programs.some((p) => p.userId === user.id && p.isActive);
    return json(res, 201, programResponse(newProgram(user, { ...body, name: body.name.trim() }, null, !hasActive)));
  }
  m = path.match(/^\/api\/programs\/(\d+)\/schedule$/);
  if (m && method === 'PUT') {
    const p = db.programs.find((x) => x.id === Number(m[1]) && x.userId === user.id);
    if (!p) return problem(res, 404, 'Not Found');
    const body = await readBody(req);
    const ok = (v) => Number.isInteger(v) && v >= 0 && v <= 127;
    if (!ok(body.trainingDays) || !ok(body.matchDays) || (body.trainingDays & body.matchDays) !== 0) return problem(res, 400, 'Validation failed', { matchDays: ['Invalid schedule.'] });
    if (body.teamDays != null && (!ok(body.teamDays) || (body.teamDays & body.matchDays) !== 0)) return problem(res, 400, 'Validation failed', { teamDays: ['Team training never on a match day.'] });
    Object.assign(p, { trainingDays: body.trainingDays, matchDays: body.matchDays, ...(body.teamDays != null ? { teamDays: body.teamDays } : {}) });
    p.teamDays = (p.teamDays ?? 0) & ~p.matchDays;
    return json(res, 200, programResponse(p));
  }
  m = path.match(/^\/api\/programs\/(\d+)(\/(activate|deactivate))?$/);
  if (m) {
    const p = db.programs.find((x) => x.id === Number(m[1]) && x.userId === user.id);
    if (!p) return problem(res, 404, 'Not Found');
    if (method === 'POST' && m[3] === 'activate') {
      db.programs.filter((x) => x.userId === user.id).forEach((x) => { x.isActive = false; });
      Object.assign(p, { isActive: true, startedAt: new Date().toISOString() });
      return json(res, 200, programResponse(p));
    }
    if (method === 'POST' && m[3] === 'deactivate') { p.isActive = false; return noContent(res); }
    if (method === 'PUT' && !m[3]) {
      const body = await readBody(req);
      Object.assign(p, { name: body.name, goal: body.goal, weeks: body.weeks, cycleWeeks: body.cycleWeeks ?? null, deloadEvery: body.deloadEvery ?? null });
      p.days = body.days.map((d) => ({ id: d.id ?? db.nextDayId++, name: d.name, notes: d.notes ?? null, exercises: d.exercises.map((x) => ({ ...x, id: db.nextPxId++ })) }));
      return json(res, 200, programResponse(p));
    }
    if (method === 'DELETE' && !m[3]) {
      const dayIds = new Set(p.days.map((d) => d.id));
      db.workouts.forEach((w) => { if (dayIds.has(w.programDayId)) Object.assign(w, { programDayId: null, updatedAt: new Date().toISOString() }); });
      db.programs = db.programs.filter((x) => x !== p);
      return noContent(res);
    }
  }

  return problem(res, 404, 'Not Found');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function serveStatic(res, url) {
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path === '/' || path === '\\') path = '/index.html';
  const file = join(wwwroot, path);
  if (!file.startsWith(wwwroot) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404); res.end('Not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP });
  res.end(readFileSync(file));
}

// ---------- Demo-Daten ----------
function seedDemo() {
  const user = addUser('demo', 'demo-password');
  const version = /CONSENT_VERSION = '([^']+)'/.exec(readFileSync(new URL('../src/legal/version.ts', import.meta.url), 'utf8'))[1];
  for (const kind of ['health', 'ai']) user.consents[kind] = { version, grantedAt: new Date().toISOString() };
  user.createdAt = new Date(Date.now() - 80 * 86400_000).toISOString();
  const plan = [
    { type: 'Gym', sets: [[1, 70, 8], [1, 72.5, 8], [1, 75, 6], [44, 55, 10], [44, 55, 10], [69, 10, 12], [9, 30, 10]] },
    { type: 'Football', sets: [['s', 12, 30, 4.6], ['s', 12, 30, 4.5], ['s', 12, 30, 4.4], ['s', 58, 20, 3.6], ['s', 58, 20, 3.5], ['d', 47, 60]] },
    { type: 'Gym', sets: [[35, 80, 6], [35, 85, 5], [35, 85, 5], [49, 70, 8], [33, 20, 10], [4, 60, 12]] },
    { type: 'Hybrid', sets: [[29, 100, 5], [29, 110, 4], ['s', 34, 2.4, 0], ['s', 34, 2.5, 0], ['s', 12, 40, 5.6]] },
  ];
  const now = new Date();
  let day = 0;
  for (let week = 10; week >= 0; week--) {
    for (const [i, session] of plan.entries()) {
      if (week === 0 && i > 1) break;
      if ((week + i) % 5 === 3) continue; // ein paar Lücken
      const date = new Date(now);
      date.setDate(date.getDate() - week * 7 - (6 - i * 2));
      date.setHours(17 + (i % 2), 30, 0, 0);
      if (date > now) continue;
      const progress = (10 - week) * 0.025; // langsame Steigerung
      const sets = session.sets.map((s) => {
        if (s[0] === 's') return { exerciseId: s[1], distance: s[2], time: s[3] ? +(s[3] * (1 - progress / 3)).toFixed(2) : null };
        if (s[0] === 'd') return { exerciseId: s[1], time: Math.round(s[2] * (1 + progress)) };
        return { exerciseId: s[0], weight: Math.round((s[1] * (1 + progress)) / 2.5) * 2.5, reps: s[2] };
      });
      saveWorkout(user, { workoutType: session.type, clientId: randomUUID(), date: date.toISOString(), durationSeconds: 3600 + i * 300, sessionRpe: 5 + ((week + i) % 4), quality: 5 + ((week * 3 + i) % 5), sets });
      day++;
    }
  }
  // Spiele am Wochenende und tägliche Check-ins (für Screenshots/Demo)
  const opponents = ['FC Neu-Ulm', 'TSV Pfuhl', 'SC Vöhringen', 'FV Senden', 'TSG Söflingen', 'SV Thalfingen', 'VfL Ulm', 'TV Wiblingen', 'SpVgg Au', 'FC Burlafingen'];
  for (let week = 0; week < 10; week++) {
    const date = new Date(Date.now() - (week * 7 + 2) * 86400_000);
    date.setHours(15, 0, 0, 0);
    saveWorkout(user, { workoutType: 'Match', clientId: randomUUID(), date: date.toISOString(), durationSeconds: (70 + (week * 7) % 21) * 60, sessionRpe: 7 + (week % 3), sets: [], match: { goals: week % 4 === 0 ? 1 : 0, assists: week % 3 === 0 ? 1 : 0, opponent: opponents[week] } });
  }
  for (let d = 0; d < 13; d++) {
    const day = new Date(Date.now() - (d + 1) * 86400_000);
    const pad = (n) => String(n).padStart(2, '0');
    const key = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    const v = (o) => 2 + ((d * 7 + o) % 4);
    db.wellness.push({ userId: user.id, date: key, sleep: v(1), energy: v(2), soreness: v(3), mood: v(0), sleepHours: 6 + (d % 3), note: null, updatedAt: day.toISOString() });
  }
  db.favorites.push({ userId: user.id, exerciseId: 1 }, { userId: user.id, exerciseId: 35 }, { userId: user.id, exerciseId: 12 });
  // Kraft-Ziele für Screenshots: Bankdrücken 125 kg 1RM, Kniebeuge 120 kg × 3
  const created = new Date(Date.now() - 70 * 86400_000).toISOString();
  db.goals.push(
    { userId: user.id, exerciseId: 1, targetWeight: 125, targetReps: 1, increment: 2.5, startE1RM: 100, targetDate: null, createdAt: created, updatedAt: created, achievedAt: null },
    { userId: user.id, exerciseId: 35, targetWeight: 120, targetReps: 3, increment: 2.5, startE1RM: null, targetDate: null, createdAt: created, updatedAt: created, achievedAt: null },
  );
  // Routinen für Screenshots: Reha seit 10 Tagen (fast immer erledigt) und Dehnen an Trainingstagen
  const dayKey = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  db.routines.push(
    { userId: user.id, clientId: 'rt-demo-rehab', title: 'Hamstring rehab (left)', kind: 'rehab', days: 127, timesPerDay: 1, startDate: dayKey(-10), endDate: dayKey(11), reason: 'Mild strain, physio cleared progressive loading.', source: 'coach',
      steps: [{ name: 'Glute bridge hold', dose: '3 x 30 s', exerciseId: null }, { name: 'Nordic Hamstring Curl', dose: '2 x 5, slow', exerciseId: 50 }, { name: 'Tempo runs', dose: '6 x 60 m @ 70 %', exerciseId: null }],
      doneDates: [-10, -9, -8, -7, -5, -4, -3, -2, -1].map(dayKey), times: ['18:00'],
      pain: [[-10, 6], [-9, 5], [-7, 5], [-5, 4], [-4, 4], [-2, 3], [-1, 2]].map(([d, level]) => ({ day: dayKey(d), level })), createdAt: created, updatedAt: created },
    { userId: user.id, clientId: 'rt-demo-stretch', title: 'Stretching after training', kind: 'mobility', days: 127, timesPerDay: 2, startDate: dayKey(-3), endDate: dayKey(25), reason: null, source: 'user',
      steps: [{ name: 'Hip flexor stretch', dose: '2 x 45 s per side', exerciseId: null }, { name: 'Plank', dose: '3 x 30 s', exerciseId: 47 }],
      doneDates: [-3, -3, -2, -1, -1, 0].map(dayKey), times: ['08:00', '20:00'], pain: [], createdAt: created, updatedAt: created },
  );
  // Plan mit Wochenplan (Training Mo/Di/Do, Spiel Sa) - zeigt Match-Day-Phasen und den Plan-Start auf dem Startbildschirm
  const prog = newProgram(user, { name: 'Speed & Strength', goal: 'Speed', weeks: 8, days: [
    { name: 'Lower body power', exercises: [{ exerciseId: 35, sets: 4, repsMin: 5, repsMax: 5, targetRpe: 8 }, { exerciseId: 50, sets: 3, repsMin: 5, repsMax: 6 }, { exerciseId: 49, sets: 3, repsMin: 8, repsMax: 8 }] },
    { name: 'Speed & agility', exercises: [{ exerciseId: 12, sets: 6, distance: 30 }, { exerciseId: 58, sets: 4, distance: 20 }] },
    { name: 'Upper body', exercises: [{ exerciseId: 1, sets: 4, repsMin: 6, repsMax: 8, targetRpe: 8 }, { exerciseId: 44, sets: 3, repsMin: 10, repsMax: 10 }] },
  ] }, null, true);
  // Mannschaftstraining Di + Do (Di: Doppeltag mit eigenem Training)
  Object.assign(prog, { trainingDays: 1 | 2 | 8, matchDays: 32, teamDays: 2 | 8 });
  // Leistungstests: zwei Testtage
  [[-60, { sprint10: 1.86, sprint30: 4.38, cmj: 36, agility: 4.72, yoyo: 1720 }], [-12, { sprint10: 1.81, sprint30: 4.29, cmj: 38.5, agility: 4.61, yoyo: 1880 }]]
    .forEach(([d, values]) => Object.entries(values).forEach(([test, value]) => db.tests.push({ userId: user.id, clientId: `ft-demo-${test}${-d}`, day: dayKey(d), test, value, notes: null, updatedAt: created })));
  // Tageswerte: Gewicht 8 Wochen leicht fallend, Eiweiß und Apple-Health-Werte der letzten Tage
  for (let d = -55; d <= 0; d++) {
    const row = { userId: user.id, day: dayKey(d), weightKg: d % 2 === 0 ? Math.round((76.2 - d * 0.025 + Math.sin(d) * 0.4) * 10) / 10 : null,
      proteinG: d > -10 && d < 0 ? 95 + ((d * 37) % 50 + 50) % 55 : null, sleepMinutes: 390 + ((d * 53) % 100 + 100) % 100,
      restingHr: d > -14 ? 52 + ((d * 7) % 4 + 4) % 4 : null, hrv: d > -14 ? 62 + ((d * 11) % 14 + 14) % 14 : null, steps: d > -14 ? 7000 + ((d * 997) % 5000 + 5000) % 5000 : null, updatedAt: created };
    if (Object.entries(row).some(([k, v]) => !['userId', 'day', 'updatedAt'].includes(k) && v != null)) db.daily.push(row);
  }
  [['quark', 30, '08:10'], ['chicken', 45, '12:40'], [null, 22, '15:05']]
    .forEach(([food, grams, time], i) => db.protein.push({ userId: user.id, clientId: `pe-demo000${i}`, day: dayKey(0), grams, food, time, updatedAt: created }));
  // Zusatz-Einheiten: eine vom Coach in 2 Tagen, eine erledigte letzte Woche
  db.planned.push(
    { userId: user.id, clientId: 'pl-demo-speed', date: dayKey(2), title: 'Speed & agility', category: 'Football', notes: 'Fresh legs, full recovery between sprints.', source: 'coach', status: 'planned', workoutClientId: null,
      exercises: [{ exerciseId: 12, sets: 6, distance: 30 }, { exerciseId: 50, sets: 2, repsMin: 5, repsMax: 5 }], createdAt: created, updatedAt: created },
    { userId: user.id, clientId: 'pl-demo-done', date: dayKey(-5), title: 'Upper body extra', category: 'Gym', notes: null, source: 'user', status: 'done', workoutClientId: null,
      exercises: [{ exerciseId: 1, sets: 3, repsMin: 6, repsMax: 8, weight: 60 }], createdAt: created, updatedAt: created },
  );
  console.log(`demo: user "demo" / "demo-password" with ${db.workouts.length} workouts`);
}
if (demo) seedDemo();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/health') return json(res, 200, 'Healthy');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(res, url);
  } catch (e) {
    console.error(e);
    return problem(res, 500, 'Internal Server Error');
  }
}).listen(port, () => console.log(`SprintLog mock API on http://localhost:${port} (${seed.length} seed exercises, ${templates.length} program templates)`));
