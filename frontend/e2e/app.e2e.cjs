// End-to-End-Tests gegen das Mock-Backend (npm run test:e2e).
// Prüft die kritischen Nutzerflüsse im echten Browser - inkl. Offline-Modus über den Service Worker.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');

const PORT = Number(process.env.E2E_PORT ?? 5199); // eigener Port: mehrere Läufe gleichzeitig möglich
const BASE = `http://localhost:${PORT}`;
let server;
let browser;

// E2E_SHARD=1/4: nur jeder vierte Test - so laufen mehrere Prozesse parallel (je eigener E2E_PORT und Mock-Server).
const [shard, shards] = (process.env.E2E_SHARD ?? '1/1').split('/').map(Number);
let testIndex = 0;
const test = (name, fn) => { if (testIndex++ % shards === shard - 1) nodeTest(name, fn); };

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'dev', 'mock-api.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => d.toString().includes('mock API') && resolve());
    server.on('exit', (code) => reject(new Error(`mock exited ${code}`)));
  });
  // CHROMIUM_PATH: optional vorhandenes Chromium nutzen (sonst das von "npx playwright install").
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});

after(async () => {
  await browser?.close();
  server?.kill();
});

async function api(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.status === 204 ? null : res.json();
}

async function newPage({ locale = 'en-US' } = {}) {
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale });
  await context.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && errors.push(m.text()));
  return { context, page, errors };
}

const PASSWORD = 'secret-password';
const CONSENT_VERSION = /CONSENT_VERSION = '([^']+)'/.exec(readFileSync(path.join(__dirname, '..', 'src', 'legal', 'version.ts'), 'utf8'))[1];

/** Registrierung über die UI. Liefert einen Bearer-Token für direkte API-Prüfungen und die Wiederherstellungscodes. */
async function registerWithCodes(page, username, { onboarding = false, aiConsent = true } = {}) {
  await page.goto(BASE);
  await page.click('[data-test=to-register]');
  await page.fill('#auth-user', username);
  await page.fill('#auth-pass', PASSWORD);
  await page.check('[data-test=auth-consent]');
  await page.click('button[type=submit]');
  // Wiederherstellungscodes werden genau einmal gezeigt und müssen bestätigt werden.
  await page.waitForSelector('[data-test=recovery-codes] li');
  const codes = await page.$$eval('[data-test=recovery-codes] li', (items) => items.map((li) => li.textContent.trim()));
  await page.check('text=I saved the codes somewhere safe');
  await page.click('button:has-text("Continue")');
  // Start-Fragen: haben einen eigenen Test, sonst überspringen
  await page.waitForSelector('[data-test=onboarding]');
  if (!onboarding) {
    await page.click('[data-test=onboarding-skip]');
    await page.waitForSelector('[data-test=onboarding]', { state: 'detached' });
    await page.click('[data-test=tour-finish]');
    await page.waitForSelector('[data-test=tour]', { state: 'detached' });
  }
  await page.waitForSelector('[data-test=start-panel]');
  // Die Browser-Sitzung liegt in httpOnly-Cookies - JavaScript sieht keinen Token.
  assert.equal(await page.evaluate(() => localStorage.getItem('sprintlog_jwt')), null);
  assert.equal(await page.evaluate(() => document.cookie), '', 'session cookies are httpOnly');
  const { token } = await api('POST', '/api/auth/login', null, { username, password: PASSWORD });
  // Erlaubnis für den KI-Coach: hat einen eigenen Test, sonst wie "auf einem anderen Gerät erteilt"
  if (aiConsent) await api('PUT', '/api/profile/consents/ai', token, { version: CONSENT_VERSION, granted: true });
  return { token, codes };
}

async function register(page, username) {
  return (await registerWithCodes(page, username)).token;
}

/** Einstellungen öffnen und gleich in einen der sechs Abschnitte gehen. */
async function openSettings(page, section) {
  await page.click('button[aria-label=Settings]');
  await page.click(`[data-settings-page=${section}]`);
}

/** Fachbegriffe RPE/RIR statt "wie viele Wdh. wären noch gegangen?" */
async function enableTerms(page, { rir = false } = {}) {
  await openSettings(page, 'training');
  await page.click('text=Terms RPE and RIR instead of plain words');
  if (rir) await page.click('text=Effort as RIR (reps in reserve) instead of RPE');
  await page.click('button[aria-label="Close"]');
}

async function logoutViaSettings(page) {
  await openSettings(page, 'account');
  await page.click('[data-test=logout]');
  await page.waitForSelector('#auth-user');
}

/** Finish -> Abschluss-Dialog -> speichern. */
async function finishWorkout(page) {
  await page.click('button:text-is("Finish")');
  await saveWorkout(page);
}

/** "Save workout" -> Zusammenfassung (Erholung, nächstes Training) erscheint und wird geschlossen. */
async function saveWorkout(page) {
  await page.click('button:has-text("Save workout")');
  await page.click('[data-test=summary-done]');
  await page.waitForSelector('[data-test=workout-summary]', { state: 'detached' });
}

/** Übung über die Auswahl in die laufende Einheit holen (Katalog ist dann ausgeblendet). */
async function addViaPicker(page, exercise, query = exercise) {
  await page.click('[data-test=add-exercise]');
  await page.fill('[data-test=picker-search]', query);
  await page.click(`[role=option]:has-text("${exercise}")`);
  await page.click('[data-test=picker-add]');
  await page.waitForSelector(`[data-block] h3:text-is("${exercise}")`);
}

/** «Plan» öffnen; mit page: gleich die Seite hinter der Zeile (program, routines, planned, goals, wellness, load, library, own). */
async function openPlan(page, section) {
  await page.click('nav >> text=PLAN');
  if (section) await page.click(`[data-plan-row=${section}]`);
}

/** Im Browser: schlechtester Kontrast eines Bildes (PNG, base64) zu einer Schriftfarbe. */
const minContrast = async ([data, css]) => {
  const img = new Image();
  img.src = `data:image/png;base64,${data}`;
  await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
  c.drawImage(img, 0, 0);
  const px = c.getImageData(0, 0, img.width, img.height).data;
  const lum = (r, g, b) => { const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
  const t = lum(...css.match(/[\d.]+/g).slice(0, 3).map(Number));
  let min = 21;
  for (let i = 0; i < px.length; i += 4) { const l = lum(px[i], px[i + 1], px[i + 2]); min = Math.min(min, (Math.max(l, t) + 0.05) / (Math.min(l, t) + 0.05)); }
  return min;
};

/** Seite im Datenbereich öffnen, egal ob gerade die Kacheln oder eine andere Seite offen ist. */
async function openData(page, section) {
  await page.waitForSelector('[data-test=data-tiles], [data-test=data-page]');
  while (await page.locator('[data-test=data-page]').count()) await page.click('[data-test=data-back]');
  await page.click(`[data-section=${section}]`);
  await page.waitForSelector(`[data-test=data-page][data-page=${section}]`);
}

/** Übungskatalog im Bereich Training öffnen und auf Gym/Platz stellen (ohne laufende Einheit). */
async function openCatalog(page, area = 'Gym') {
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.click('[data-test=open-catalog]');
  await page.click(`[data-area=${area}]`);
}

async function logSet(page, exercise) {
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.waitForSelector('[data-test=open-catalog], [data-test=workout]');
  if (await page.locator('[data-test=open-catalog]').count()) await page.click('[data-test=open-catalog]');
  await page.click(`h3:text-is("${exercise}")`);
  await page.waitForSelector('button:has-text("Log set")');
  await page.click('button:has-text("Log set")');
  await page.waitForSelector('button:has-text("Log set")', { state: 'detached' });
}

test('register, log gym + field sets, finish -> stored on server with client date', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `e2e_${Date.now()}`);

  await logSet(page, 'Bench Press');
  await page.waitForSelector('[data-test=workout]'); // ab dem ersten Satz: Einheit als Blöcke
  await addViaPicker(page, 'Running / Sprints', 'sprint');
  await page.click('[data-block] h3:text-is("Running / Sprints")');
  await page.fill('#in-distance', '40');
  await page.fill('#in-time', '5.1');
  await page.click('button:has-text("Log set")');
  await finishWorkout(page);
  await page.waitForSelector('text=Hybrid');

  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.equal(history[0].workoutType, 'Hybrid');
  assert.deepEqual(history[0].sets.map((s) => s.exerciseName), ['Bench Press', 'Running / Sprints']);
  assert.equal(history[0].sets[1].distance, 40);
  assert.equal(history[0].sets[1].time, 5.1);
  assert.ok(history[0].clientId, 'clientId sent for idempotency');

  // Auswertungen inkl. Chart.js laufen unter der strikten CSP (Verstöße wären Konsolenfehler).
  await openData(page, 'overview');
  await page.waitForSelector('canvas[aria-label="Weekly totals chart"]');
  await openData(page, 'progress');
  await page.waitForSelector('canvas[aria-label="Progress chart"]');
  await openData(page, 'calendar');
  await page.waitForSelector('[data-test=calendar-grid] [data-level="4"]'); // heutiger Tag mit den beiden Einheiten
  assert.equal(await page.evaluate(() => window.__cspViolations?.length ?? 0), 0, 'no CSP violations');
  assert.deepEqual(errors, []);
  await context.close();
});

test('offline: app loads from service worker, saves workout locally and syncs once online', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `offline_${Date.now()}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');

  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('text=Offline');
  await page.waitForSelector('[data-test=start-panel]');

  await logSet(page, 'Bench Press');
  await finishWorkout(page);
  await page.waitForSelector('text=Pending sync');
  assert.equal((await api('GET', '/api/workouts/history', token)).length, 0);

  await context.setOffline(false);
  await page.waitForSelector('text=Pending sync', { state: 'detached', timeout: 10000 });
  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1, 'synced exactly once');
  assert.deepEqual(errors, []);
  await context.close();
});

test('legacy v2 offline queue is migrated and synced without duplicates', async () => {
  const { page, context } = await newPage();
  const token = await register(page, `legacy_${Date.now()}`);
  await page.evaluate(() => {
    localStorage.setItem('sync_queue', JSON.stringify([
      { id: Date.now() - 86400000, workoutType: 'Gym', status: 'pending', sets: [{ exerciseId: 1, name: 'Bench Press', weight: 60, reps: 8, distance: 0, time: 0 }] },
    ]));
  });
  await page.reload();
  await page.waitForFunction(() => !localStorage.getItem('sync_queue'));
  await page.waitForTimeout(800);
  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.equal(history[0].sets[0].weight, 60);
  await context.close();
});

test('custom exercise, favorites, delete workout', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `custom_${Date.now()}`);

  await openCatalog(page);
  await page.fill('input[type=search]', 'Tire Flip');
  await page.click('text=Create "Tire Flip"');
  await page.click('button:has-text("Distance + Time")');
  await page.click('button:has-text("Create & log")');
  await page.waitForSelector('text=Distance (m)');
  await page.click('button:has-text("Log set")');
  await finishWorkout(page);
  await page.waitForSelector('article:has-text("Tire Flip")');

  const exercises = await api('GET', '/api/exercises', token);
  const sled = exercises.find((e) => e.name === 'Tire Flip');
  assert.equal(sled.isCustom, true);
  assert.equal(sled.trackingType, 'DistanceTime');

  await page.click('article >> button:has-text("Delete")');
  await page.click('[role=alertdialog] >> button:has-text("Delete")');
  await page.waitForSelector('text=Workout deleted.');
  assert.equal((await api('GET', '/api/workouts/history', token)).length, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('RPE, warm-up, session RPE and notes are saved; editing a workout updates it via PUT', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `edit_${Date.now()}`);
  await enableTerms(page);

  // Aufwärmsatz + Arbeitssatz mit RPE
  await openCatalog(page);
  await page.click('h3:text-is("Bench Press")');
  await page.fill('#in-weight', '40');
  await page.check('text=Warm-up');
  await page.click('button:has-text("Log set")');
  await page.click('button[aria-label="Stop timer"]');
  await page.click('h3:text-is("Bench Press")');
  await page.fill('#in-weight', '80');
  await page.click('.preset-btn:text-is("8.5")');
  await page.click('button:has-text("Log set")');

  await page.click('button:has-text("Finish")');
  await page.click('[aria-label="Finish workout"] button:text-is("7")');
  await page.fill('#finish-notes', 'Good session');
  await saveWorkout(page);
  await page.waitForSelector('text=Good session');

  let [w] = await api('GET', '/api/workouts/history', token);
  assert.equal(w.sessionRpe, 7);
  assert.equal(w.notes, 'Good session');
  assert.equal(w.sets[0].isWarmup, true);
  assert.equal(w.sets[1].rpe, 8.5);

  // Bearbeiten: Gewicht des Arbeitssatzes ändern
  await page.click('article >> button:text-is("Edit")');
  await page.waitForSelector('text=Editing workout'); // Bearbeiten direkt in den Übungs-Blöcken
  await page.click('[data-block] button[aria-label^="Edit set"] >> nth=1');
  await page.fill('#in-weight', '82.5');
  await page.click('button:has-text("Update set")');
  await page.click('button:text-is("Save")');
  await page.click('button:has-text("Save changes")');
  await page.waitForSelector('text=Workout updated.');
  await page.waitForTimeout(500);

  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1, 'edit does not create a second workout');
  w = history[0];
  assert.equal(w.sets[1].weight, 82.5);
  assert.equal(w.sessionRpe, 7, 'session RPE kept');
  assert.deepEqual(errors, []);
  await context.close();
});

test('editing offline queues the change and syncs it with PUT once online', async () => {
  const { page, context } = await newPage();
  const token = await register(page, `offedit_${Date.now()}`);
  await logSet(page, 'Bench Press');
  await finishWorkout(page);
  await page.waitForSelector('article:has-text("Bench Press")');
  await page.waitForFunction(() => !document.body.innerText.includes('Pending sync'));

  await context.setOffline(true);
  await page.click('article >> button:text-is("Edit")');
  await page.click('[data-block] button[aria-label^="Edit set"]');
  await page.fill('#in-reps', '3');
  await page.click('button:has-text("Update set")');
  await page.click('button:text-is("Save")');
  await page.click('button:has-text("Save changes")');
  await page.waitForSelector('text=Edit pending');
  assert.notEqual((await api('GET', '/api/workouts/history', token))[0].sets[0].reps, 3);

  await context.setOffline(false);
  await page.waitForSelector('text=Edit pending', { state: 'detached', timeout: 10000 });
  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.equal(history[0].sets[0].reps, 3);
  await context.close();
});

test('training program: start template, follow the plan day, next day rotates', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `plan_${Date.now()}`);

  await openPlan(page, 'library');
  await page.click('div.glass-panel:has(h4:text-is("Full Body Beginner")) >> button:text-is("Start")');
  await page.waitForSelector('[data-test=plan-week-title] >> text=Week 1 of');
  const [program] = await api('GET', '/api/programs', token);
  assert.equal(program.isActive, true);

  await page.waitForSelector('[data-test=plan-day] h2:text-is("Full body A")');
  await page.click('[data-test=plan-start]');
  await page.waitForSelector('text=0/12');
  await page.click('[data-block] h3:text-is("Barbell Squat")');
  await page.waitForSelector('text=Pick a weight for 10 reps');
  await page.fill('#in-weight', '60');
  await page.click('button:has-text("Log set")');
  await page.click('button[aria-label="Stop timer"]');
  await page.waitForSelector('text=1/12');

  await finishWorkout(page);
  // Verlauf: Plan-Tag ist der Titel der Einheit
  await page.waitForSelector('[data-test=history-toggle] >> text=Full Body Beginner · Full body A');
  const [workout] = await api('GET', '/api/workouts/history', token);
  assert.equal(workout.programDayId, program.days[0].id);

  await openPlan(page);
  await page.waitForSelector('[data-event=logged] h2:text-is("Full body A")');
  await page.click('[data-plan-row=program]');
  await page.waitForSelector('[data-program-day][aria-expanded=true] >> text=Full body B');
  assert.deepEqual(errors, []);
  await context.close();
});

test('periodized template: week-1 prescription and notes, set note and RIR are saved', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `prev_${Date.now()}`);

  // RIR statt einfacher Worte
  await enableTerms(page, { rir: true });

  await openPlan(page, 'library');
  await page.click('button[role=radio]:text-is("Field & prevention")');
  await page.waitForSelector('[data-template=fifa-11-plus]');
  assert.equal(await page.locator('[data-template=gzclp]').count(), 0, 'gym templates are filtered out');
  await page.click('[data-template=hamstring-groin-shield] >> button:text-is("Start")');
  await page.waitForSelector('[data-test=plan-week-title] >> text=Week 1 of');
  await page.click('[data-test=plan-start]');

  // Woche 1 des Nordic-Protokolls: 2 × 5, mit Hinweis
  await page.waitForSelector('text=Partner holds the heels, fall as slowly as possible');
  await page.waitForSelector('text=2 × 5');
  await page.click('[data-block] h3:text-is("Nordic Hamstring Curls")');
  await page.waitForSelector('text=reps in reserve');
  await page.click('button[data-rpe="8"]');
  assert.equal((await page.textContent('button[data-rpe="8"]')).trim(), '2', 'RPE 8 is shown as RIR 2');
  await page.click('text=+ Note');
  await page.fill('#in-set-note', 'Felt it in the left hamstring');
  await page.click('button:has-text("Log set")');
  await page.click('button[aria-label="Stop timer"]');

  await finishWorkout(page);
  await page.waitForSelector('[data-test=set-note]:text-is("Felt it in the left hamstring")');
  await page.waitForSelector('text=RIR 2');
  const [workout] = await api('GET', '/api/workouts/history', token);
  assert.equal(workout.sets[0].note, 'Felt it in the left hamstring');
  assert.equal(workout.sets[0].rpe, 8);
  assert.deepEqual(errors, []);
  await context.close();
});

test('navigation: a running workout opens by itself after a restart, home leads back to it', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `nav_${Date.now()}`);
  // Start zeigt den Tag, der Katalog liegt unter Training
  assert.equal(await page.locator('[data-ex]').count(), 0);
  await page.click('[data-test=start-empty]');
  await page.fill('[data-test=picker-search]', 'bench'); // ohne Suche steckt die Übung in ihrer Familie
  await page.click('[data-pick="1"]');
  await page.click('[data-test=picker-add]');
  await page.waitForSelector('[data-test=workout]');
  await page.reload();
  await page.waitForSelector('[data-test=workout]');
  await page.waitForSelector('[data-test=tab-live]', { state: 'attached' });
  await page.click('nav >> text=HOME');
  assert.equal(await page.locator('[data-test=start-empty], [data-test=coach-build]').count(), 0, 'only one main action');
  await page.click('[data-test=resume-workout]');
  await page.waitForSelector('[data-test=workout]');
  assert.deepEqual(errors, []);
  await context.close();
});

test('newcomer: questions after registration, a fitting plan, the first set, other device knows the sport', async () => {
  const { page, errors, context } = await newPage();
  const username = `new_${Date.now()}`;
  const { token } = await registerWithCodes(page, username, { onboarding: true });
  await page.click('[data-sport=gym]');
  await page.reload(); // mitten in den Fragen neu geladen: sie sind noch da
  await page.click('[data-sport=gym]');
  await page.click('[data-focus=fitness]');
  await page.click('[data-days="3"]');
  await page.click('[data-level=Beginner]');
  await page.click('[data-test=onboarding] .btn-primary');
  await page.waitForSelector('[data-test=onboarding]', { state: 'detached' });
  // Rundgang: jeder Schritt zeigt auf eine echte Taste
  for (const step of ['start', 'log', 'plan', 'progress']) {
    await page.waitForSelector(`[data-test=tour][data-step=${step}] [data-test=tour-spot]`);
    await page.click('[data-test=tour-next]');
  }
  await page.waitForSelector('[data-test=tour]', { state: 'detached' });
  const [program] = await api('GET', '/api/programs', token);
  assert.equal(program.matchDays, 0);
  assert.equal((await waitFor(async () => { const p = await api('GET', '/api/profile/athlete', token); return p.sport ? p : null; })).sport, 'gym');
  await page.click('[data-test=start-plan]');
  await page.waitForSelector('[data-test=workout]');
  // Vor der ersten Übung geht die Karte von selbst auf, nach dem Neuladen nicht noch einmal
  await page.click('[data-test=guide-go]');
  await page.waitForSelector('[data-test=exercise-info]', { state: 'detached' });
  await page.reload();
  await page.waitForSelector('[data-test=workout]');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('[data-test=exercise-info]').count(), 0);
  await page.click('[data-test=log-ghost] >> nth=0');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Training: start button, shortcuts and search fit on one screen, the catalog opens on tap and leads back', async () => {
  const { page, errors, context } = await newPage();
  await page.setViewportSize({ width: 390, height: 664 }); // iPhone 14 in Safari mit Leisten
  await register(page, `plate_${Date.now()}`);
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  const find = await page.locator('[data-test=open-catalog]').boundingBox();
  const bar = await page.locator('[data-test=main-tabs]').boundingBox();
  assert.ok(find.y + find.height <= bar.y, `search row above the tab bar (${find.y + find.height} <= ${bar.y})`);
  await page.click('[data-test=open-catalog]');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('type')), 'search');
  await page.waitForSelector('[data-ex="1"]');
  await page.click('[data-test=catalog-back]');
  assert.equal(await page.locator('[data-ex]').count(), 0);
  await page.click('[data-test=start-session]');
  await page.waitForSelector('[data-test=picker-search]');
  assert.deepEqual(errors, []);
  await context.close();
});

test('newcomer without a plan: skipping leaves one clear button on Home', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `skip_${Date.now()}`);
  await page.waitForSelector('[data-test=start-empty] >> text=Start first workout');
  assert.equal(await page.locator('.start-panel .today-cta').count(), 1);
  assert.equal(await page.locator('[data-test=today-todo], [data-test=recovery-card]').count(), 0);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  assert.equal(await page.locator('[data-test=onboarding]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('football can be switched off and on in the settings: pitch and matches disappear, nothing is deleted', async () => {
  const { page, errors, context } = await newPage();
  const username = `sport_${Date.now()}`;
  const token = await register(page, username);
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.waitForSelector('[data-test=log-match]');
  await openSettings(page, 'profile');
  await page.click('[data-sport-option=gym]');
  await page.click('[data-test=settings] button[aria-label="Close"]');
  await page.waitForSelector('[data-test=log-match]', { state: 'detached' });
  assert.equal((await waitFor(async () => { const p = await api('GET', '/api/profile/athlete', token); return p.sport ? p : null; })).sport, 'gym');
  await page.reload();
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.waitForSelector('[data-test=start-session]');
  assert.equal(await page.locator('[data-test=log-match], [data-test=log-team]').count(), 0);
  await page.click('[data-test=open-catalog]');
  assert.equal(await page.locator('[data-test=area-switch]').count(), 0);
  await page.click('[data-test=catalog-back]');
  await openSettings(page, 'profile');
  await page.click('[data-sport-option=football]');
  await page.click('[data-test=settings] button[aria-label="Close"]');
  await page.waitForSelector('[data-test=log-match]');
  assert.deepEqual(errors, []);
  await context.close();
});

test('match without sets is saved, edited and counted; daily check-in is stored', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `match_${Date.now()}`);

  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.click('[data-test=log-match]');
  await page.fill('#match-minutes', '80');
  await page.click('[data-match-rpe="8"]');
  await page.waitForSelector('text=training load 640 AU');
  await page.fill('#match-opponent', 'TSV Pfuhl');
  await page.fill('input[placeholder="0"] >> nth=0', '1');
  await page.click('button:has-text("Save match")');
  await page.waitForSelector('[data-test=match-summary] >> text=vs TSV Pfuhl');
  await page.waitForSelector('text=1 G · 0 A');

  let history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.deepEqual([history[0].workoutType, history[0].durationSeconds, history[0].sessionRpe, history[0].sets.length, history[0].match.goals], ['Match', 4800, 8, 0, 1]);

  // Bearbeiten öffnet wieder den Spiel-Dialog
  await page.click('article >> button:text-is("Edit")');
  await page.fill('#match-minutes', '90');
  await page.click('button:has-text("Save changes")');
  await page.waitForSelector('text=Workout updated.');
  await page.waitForTimeout(400);
  history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1, 'edit does not create a second match');
  assert.equal(history[0].durationSeconds, 5400);

  // Check-in
  await openPlan(page, 'wellness');
  await page.click('[data-test=check-in]');
  for (const [field, value] of [['sleep', 4], ['energy', 5], ['soreness', 3], ['mood', 4]]) await page.click(`[data-wellness="${field}-${value}"]`);
  await page.click('button:has-text("Save check-in")');
  await page.waitForSelector('[data-test=readiness]:text-is("75%")');
  assert.match(await page.textContent('[data-test=readiness-why]'), /0 of 7/);
  await page.waitForTimeout(300);
  const wellness = await api('GET', '/api/wellness', token);
  assert.deepEqual([wellness.length, wellness[0].sleep, wellness[0].energy], [1, 4, 5]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('settings: six sections without scrolling, back to the overview, rest seconds survive an emptied field and a reload', async () => {
  const { page, errors, context } = await newPage({ viewport: { width: 390, height: 664 } });
  await register(page, `set_${Date.now()}`);
  await page.click('button[aria-label=Settings]');
  await page.waitForSelector('[data-settings-page]');
  assert.equal(await page.locator('[data-settings-page]').count(), 6);
  const fits = () => page.evaluate(() => { const p = document.querySelector('[data-test=settings]'); return p.scrollHeight <= p.clientHeight && p.scrollWidth <= p.clientWidth; });
  assert.ok(await fits(), 'the overview needs no scrolling');
  // «Problem melden»: die Seite bleibt stehen, die Adresse steht auch ohne Mail-Programm da
  await page.click('[data-test=settings-report]');
  await page.waitForSelector('text=write to sprintlog.client@gmail.com');
  assert.equal(await page.locator('[data-settings-page]').count(), 6);
  await page.click('[data-settings-page=training]');
  await page.click('[data-test=rest-gym] button >> nth=1');
  await page.fill('[data-test=rest-field] input', '');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-settings-page=training] >> text=Rest: gym 105 s, pitch 120 s');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-settings-page')), 'training');
  await page.reload();
  await openSettings(page, 'training');
  assert.equal(await page.inputValue('[data-test=rest-gym] input'), '105');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=settings]', { state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('language: browser language is detected, switching in settings translates the app and persists', async () => {
  // Deutscher Browser -> Anmeldemaske auf Deutsch, ohne etwas einzustellen.
  const german = await newPage({ locale: 'de-DE' });
  await german.page.goto(BASE);
  await german.page.waitForSelector('text=Passwort vergessen?');
  assert.equal(await german.page.evaluate(() => document.documentElement.lang), 'de');
  assert.deepEqual(german.errors, []);
  await german.context.close();

  const { page, errors, context } = await newPage();
  await register(page, `lang_${Date.now()}`);
  await openSettings(page, 'profile');
  await page.click('button[lang=ru]');
  await page.click('button[aria-label="Закрыть"]');
  await page.waitForSelector('nav >> text=ПЛАН');
  // Standard-Übungen und Vorlagen werden übersetzt.
  await openCatalog(page);
  await page.waitForSelector('h3:text-is("Жим штанги лёжа")');
  await page.click('nav >> text=ПЛАН');
  await page.click('[data-plan-row=library]');
  await page.waitForSelector('h4:text-is("Сила для футболиста 2x")');
  // Nach dem Neuladen bleibt die Sprache erhalten.
  await page.reload();
  await page.waitForSelector('nav >> text=ДАННЫЕ');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ru');
  assert.deepEqual(errors, []);
  await context.close();
});

test('forgot password: recovery code and e-mail reset link, sessions are httpOnly cookies', async () => {
  const { page, errors, context } = await newPage();
  const username = `rec_${Date.now()}`;
  const { codes } = await registerWithCodes(page, username);
  assert.equal(codes.length, 10);

  const cookies = await context.cookies();
  for (const name of ['sl_at', 'sl_rt']) {
    const c = cookies.find((x) => x.name === name);
    assert.ok(c?.httpOnly, `${name} is httpOnly`);
    assert.equal(c.sameSite, 'Strict');
  }

  // 1. Mit Wiederherstellungscode
  await logoutViaSettings(page);
  await page.click('[data-test=forgot]');
  await page.click('text=Use a recovery code instead');
  await page.fill('#auth-user', username);
  await page.fill('#auth-code', codes[0].replace('-', '').toLowerCase());
  await page.fill('#auth-new', 'recovered-password-1');
  await page.click('button:has-text("Set new password")');
  await page.waitForSelector('[data-test=start-panel]');
  assert.equal((await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: PASSWORD }) })).status, 401);

  // 2. E-Mail hinterlegen und bestätigen
  await openSettings(page, 'account');
  await page.click('text=E-mail for password reset');
  await page.fill('[data-test=security] input[type=email]', `${username}@example.com`);
  await page.fill('[data-test=security] input[placeholder="Confirm with password"]', 'recovered-password-1');
  await page.click('[data-test=security] button:has-text("Save")');
  await page.waitForSelector('text=We sent a confirmation link');
  const verify = (await api('GET', '/api/__test/outbox')).at(-1);
  await page.goto(verify.link);
  await page.waitForSelector('text=E-mail confirmed');
  assert.ok(!page.url().includes('verify='), 'token removed from the address bar');

  // 3. Passwort per E-Mail-Link zurücksetzen
  await logoutViaSettings(page);
  await page.click('[data-test=forgot]');
  await page.fill('#auth-login', `${username}@example.com`);
  await page.click('button:has-text("Send reset link")');
  await page.waitForSelector('text=a reset link is on its way');
  const reset = (await api('GET', '/api/__test/outbox')).at(-1);
  assert.ok(reset.link.includes('reset='));
  await page.goto(reset.link);
  await page.fill('#auth-new', 'from-email-password-2');
  await page.click('button:has-text("Save new password")');
  await page.waitForSelector('[data-test=start-panel]');
  const login = await api('POST', '/api/auth/login', null, { username, password: 'from-email-password-2' });
  assert.ok(login.token);
  assert.deepEqual(errors, []);
  await context.close();
});

test('older app versions with a token in localStorage are moved to a cookie session', async () => {
  const username = `legacytok_${Date.now()}`;
  const registered = await api('POST', '/api/auth/register', null, { username, password: PASSWORD, healthConsent: CONSENT_VERSION });
  const { page, errors, context } = await newPage();
  await page.goto(BASE);
  await page.evaluate(([token, user]) => {
    localStorage.setItem('sprintlog_jwt', token);
    localStorage.setItem('sprintlog:user', JSON.stringify(user));
  }, [registered.token, { userId: registered.userId, username }]);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.waitForFunction(() => !localStorage.getItem('sprintlog_jwt'));
  assert.ok((await context.cookies()).some((c) => c.name === 'sl_rt'), 'refresh cookie issued');
  // Schreiben funktioniert mit der neuen Cookie-Sitzung
  await logSet(page, 'Bench Press');
  await finishWorkout(page);
  assert.equal((await api('GET', '/api/workouts/history', registered.token)).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('flaky gym network: a failed send without any offline event is shown and can be sent with one tap', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `flaky_${Date.now()}`);

  // Der Browser hält sich für online, aber der Request scheitert (Funkloch) - kein 'offline'/'online'-Event.
  await page.route('**/api/workouts', (route) => route.abort('connectionreset'));
  await logSet(page, 'Bench Press');
  await finishWorkout(page);
  await page.waitForSelector('[data-testid=unsent-banner]:has-text("only on this device")');
  // Ehrliche Meldung: nicht "gespeichert", sondern "auf dem Gerät gespeichert, wird synchronisiert".
  await page.waitForSelector('text=Workout saved offline - will sync automatically.');
  if (process.env.SHOT_DIR) { await page.waitForTimeout(3500); await page.screenshot({ path: path.join(process.env.SHOT_DIR, "unsent-banner.png") }); }
  assert.equal((await api('GET', '/api/workouts/history', token)).length, 0);

  await page.unroute('**/api/workouts');
  await page.click('[data-testid=unsent-banner] button:has-text("Send now")');
  await page.waitForSelector('[data-testid=unsent-banner]', { state: 'detached', timeout: 10000 });
  assert.equal((await api('GET', '/api/workouts/history', token)).length, 1, 'synced exactly once');
  assert.deepEqual(errors.filter((e) => !e.includes('ERR_CONNECTION_RESET')), []);
  await context.close();
});

test('exercise filter at home: only exercises without equipment, also while searching, can be switched off', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `home_${Date.now()}`);
  await page.click('[data-test=start-empty]');
  await page.click('[data-test=picker-home]');
  // Suche: Liegestütze bleiben, Langhantel fällt weg, der Filter bleibt sichtbar
  await page.fill('[data-test=picker-search]', 'push-ups');
  await page.waitForSelector('[data-pick="46"]');
  await page.fill('[data-test=picker-search]', 'barbell bench');
  await page.waitForSelector('[data-test=picker-home-off]');
  assert.equal(await page.locator('[data-pick]').count(), 0);
  assert.equal(await page.getAttribute('[data-test=picker-home]', 'aria-pressed'), 'true');
  await page.click('[data-test=picker-home-off]');
  await page.waitForSelector('[data-pick]');
  // Info-Seite nennt Gerät und Muskeln
  await page.fill('[data-test=picker-search]', 'close-grip bench');
  await page.click('[data-info="78"]');
  await page.click('[data-info-tab=muscles]');
  assert.match(await page.innerText('[data-meta=equipment]'), /Barbell/);
  assert.match(await page.innerText('[data-meta=primary]'), /Triceps/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('exercise choice by zone: several zones -> family -> variant, search and favorites stay one tap away', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `zones_${Date.now()}`);
  await page.click('[data-test=start-empty]');
  await page.click('[data-zone=chest]');
  await page.click('[data-zone=back]');
  assert.equal(await page.locator('[data-family=squat]').count(), 0, 'legs are not shown');
  await page.click('[data-family=flatPress]');
  await page.click('[data-pick="30"]');
  // Eine andere Familie aufklappen schließt die erste, die Auswahl bleibt und wird gezählt
  await page.click('[data-family=row]');
  assert.equal(await page.locator('[data-pick="30"]').count(), 0);
  await page.click('[data-pick="38"]');
  assert.match(await page.innerText('[data-family=flatPress]'), /\b1\b/);
  // Suche und Favoriten mit einem Tipp
  await page.fill('[data-test=picker-search]', 'plank');
  await page.waitForSelector('[data-pick="47"]');
  await page.fill('[data-test=picker-search]', '');
  await page.click('[role=tab]:has-text("Favorites")');
  assert.equal(await page.locator('[data-zone]').count(), 0);
  await page.click('[data-test=picker-add]:has-text("Add 2 exercises")');
  await page.waitForSelector('[data-block="30"]');
  await page.waitForSelector('[data-block="38"]');
  // Neu geöffnet: keine alte Zone. Beim Ersetzen: gleich die Zone der alten Übung
  await page.click('[data-test=add-exercise]');
  await page.waitForSelector('[data-zone=chest][aria-pressed=false]');
  await page.click('[role=dialog] button[aria-label="Close"]');
  await page.click('[data-block="30"] button[aria-haspopup=dialog]');
  await page.click('[data-test=block-sheet] [role=menuitem]:has-text("Replace")');
  await page.waitForSelector('[data-zone=chest][aria-pressed=true]');
  assert.deepEqual(errors, []);
  await context.close();
});

test('goes well with: reason, details and adding, from the picker and from the running workout', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `pairs_${Date.now()}`);
  await page.click('[data-test=start-empty]');
  await page.fill('[data-test=picker-search]', 'bench press');
  await page.click('[data-info="1"]');
  await page.click('[data-info-tab=muscles]');
  const first = page.locator('[data-test=info-pairings] li').first();
  assert.match(await first.innerText(), /Row[\s\S]*Opposite muscles/);
  const id = await first.locator('[data-pair]').getAttribute('data-pair');
  // In der Auswahl: "+" merkt vor, der Vorschlag verschwindet aus der Liste
  await first.locator('[data-pair-add]').click();
  await page.waitForSelector(`[data-pair="${id}"]`, { state: 'detached' });
  await page.click('[data-test=exercise-info] button:has-text("Select")');
  await page.click('[data-test=picker-add]:has-text("Add 2 exercises")');
  await page.waitForSelector(`[data-block="${id}"]`);
  // In der laufenden Einheit: "+" hängt die Übung direkt an, schon Vorhandenes wird nicht vorgeschlagen
  await page.waitForSelector('[data-test=exercise-info]', { state: 'detached' });
  await page.click('[data-block="1"] button[aria-haspopup=dialog]');
  await page.click('[data-test=block-sheet] [role=menuitem] >> nth=0');
  await page.click('[data-info-tab=muscles]');
  await page.waitForSelector('[data-test=info-pairings]');
  assert.equal(await page.locator(`[data-pair="${id}"]`).count(), 0);
  const next = await page.locator('[data-pair]').first().getAttribute('data-pair');
  await page.click(`[data-pair-add="${next}"]`);
  await page.waitForSelector(`[data-block="${next}"]`, { state: 'attached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('one tap per set: add exercises, ghost rows are prefilled, repeat last workout reuses every set', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `tap_${Date.now()}`);

  await page.click('[data-test=start-empty]');
  // Neue Katalog-Übungen (v7) über Slang/Marke findbar
  await page.fill('[data-test=picker-search]', 'пуловер');
  await page.waitForSelector('[role=option]:has-text("Pullover Machine")');
  await page.fill('[data-test=picker-search]', 'hammer strength');
  assert.ok(await page.locator('[role=option]:has-text("Hammer Strength")').count() >= 4, 'Hammer Strength machines');
  // Mehrsprachige Suche: deutscher Begriff findet die englische Übung, Synonym findet Kreuzheben.
  await page.fill('[data-test=picker-search]', 'bankdrücken');
  await page.click('[role=option]:has-text("Bench Press")');
  await page.fill('[data-test=picker-search]', 'kreuzheben');
  await page.click('[role=option]:has-text("Deadlift (Conventional)")');
  await page.click('[data-test=picker-add]:has-text("Add 2 exercises")');

  const bench = page.locator('[data-block="1"]');
  await bench.locator('[data-test=ghost-weight]').fill('80');
  await bench.locator('[data-test=ghost-reps]').fill('5');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  // Nächster Satz übernimmt die Werte -> ein Tipp
  assert.equal(await bench.locator('[data-test=ghost-weight]').inputValue(), '80');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');

  const dead = page.locator('[data-block="63"]');
  await dead.locator('[data-test=ghost-weight]').fill('120');
  await dead.locator('[data-test=ghost-reps]').fill('3');
  await dead.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');

  await page.click('[data-test=finish-workout]');
  await saveWorkout(page);
  let history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].sets.map((s) => [s.exerciseId, s.weight, s.reps]), [[1, 80, 5], [1, 80, 5], [63, 120, 3]]);

  // Wiederholen: gleiche Übungen, jeder Satz vorausgefüllt, nichts ist schon geloggt
  await page.click('nav >> text=TRAINING');
  await page.click('[data-test=start-repeat]');
  await page.waitForSelector('[data-block="1"] [data-test=ghost-row]');
  assert.equal(await page.locator('[data-block="1"] [data-test=ghost-weight]').inputValue(), '80');
  assert.equal(await page.locator('[data-block="63"] [data-test=ghost-weight]').inputValue(), '120');
  assert.equal(await page.locator('[data-test=finish-workout]').isDisabled(), true, 'nothing logged yet');
  assert.deepEqual(errors, []);
  await context.close();
});

test('obsidian export: quality is saved, lines match the vault format and are copied', async () => {
  const { page, errors, context } = await newPage();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const token = await register(page, `obs_${Date.now()}`);

  await page.click('[data-test=start-empty]');
  await page.fill('[data-test=picker-search]', 'bench press');
  await page.click('[role=option]:has-text("Bench Press") >> nth=0');
  await page.click('[data-test=picker-add]');
  const bench = page.locator('[data-block="1"]');
  await bench.locator('[data-test=ghost-weight]').fill('80');
  await bench.locator('[data-test=ghost-reps]').fill('5');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');

  await page.click('[data-test=finish-workout]');
  await page.click('[aria-label="Finish workout"] button:text-is("8")');
  await page.click('[data-quality="7"]');
  await page.fill('[aria-label="Finish workout"] input[type=number]', '60');
  await saveWorkout(page);
  await page.waitForSelector('text=Quality 7/10');
  const [w] = await api('GET', '/api/workouts/history', token);
  assert.equal(w.quality, 7);

  await page.click('[data-test=obsidian-open]');
  const text = await page.inputValue('[data-test=obsidian-text]');
  assert.equal(text, '- [ses:: gym] [min:: 60] [rpe:: 8] [qual:: 7] [part:: push]\n- [lift:: Bench Press] [kg:: 80] [reps:: 5] [sets:: 2] [rir:: ]');
  await page.click('[data-test=obsidian-copy]');
  await page.waitForSelector('text=Copied');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText().then((x) => x.replaceAll('\r\n', '\n'))), text); // Windows liefert CRLF
  assert.deepEqual(errors, []);
  await context.close();
});

test('workout UX: exercise info in picker, RPE right after the set, swipe delete + undo, done, action sheet', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `ux_${Date.now()}`);

  await page.click('[data-test=start-empty]');
  // Info-Seite aus dem Picker: Technik + "Auswählen"
  await page.fill('[data-test=picker-search]', 'bench press');
  await page.click('[data-info="1"]');
  await page.waitForSelector('[data-test=exercise-info] >> text=My numbers');
  // Ausführliche Anleitung statt der drei kurzen Hinweise
  assert.deepEqual(await page.$$eval('[data-test=info-howto] [data-howto]', (els) => els.map((el) => el.dataset.howto)), ['setup', 'move', 'mistakes', 'feel', 'start']);
  assert.match(await page.getAttribute('[data-test=info-video]', 'href'), /^https:\/\/www\.youtube\.com\/results\?search_query=Bench%20Press/);
  await page.click('[data-test=info-slow]');
  assert.equal(await page.getAttribute('[data-test=info-slow]', 'aria-pressed'), 'true');
  await page.click('[data-test=info-pick]');
  await page.waitForSelector('[data-test=exercise-info]', { state: 'detached' });
  await page.fill('[data-test=picker-search]', 'kreuzheben');
  await page.click('[role=option]:has-text("Deadlift (Conventional)")');
  await page.fill('[data-test=picker-search]', 'barbell squat');
  await page.click('[role=option]:has-text("Barbell Squat")');
  await page.click('[data-test=picker-add]:has-text("Add 3 exercises")');

  const bench = page.locator('[data-block="1"]');
  await bench.locator('[data-test=ghost-weight]').fill('80');
  await bench.locator('[data-test=ghost-reps]').fill('5');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  // RPE direkt unter dem Satz - ein Tipp, kein Dialog
  // Einfache Worte: gefragt wird nach übrigen Wdh., gespeichert RPE
  assert.match(await bench.locator('[data-test=rpe-strip]').innerText(), /How many more reps could you have done\?/);
  assert.equal((await bench.locator('[data-test=rpe-strip] [data-rpe="8"]').innerText()).trim(), '2');
  await bench.locator('[data-test=rpe-strip] [data-rpe="8"]').click();
  await bench.locator('[data-test=rpe-strip]').waitFor({ state: 'detached' });
  await bench.locator('[data-test=set-row]:has-text("2 left")').waitFor();

  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  assert.equal(await bench.locator('[data-test=set-row]').count(), 2);

  // Nach links wischen = löschen, Rückgängig stellt ihn wieder her
  const row = bench.locator('[data-test=set-row]').nth(1);
  const box = await row.boundingBox();
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForSelector('text=Set deleted.');
  await bench.locator('[data-test=set-row]').nth(1).waitFor({ state: 'detached' });
  await page.click('[role=status]:has-text("Set deleted") [data-test=toast-action]');
  await bench.locator('[data-test=set-row]').nth(1).waitFor();

  // Löschen auch im Bearbeiten-Dialog
  await bench.locator('[data-test=set-row]').nth(1).click();
  await page.click('[data-test=delete-set]');
  await bench.locator('[data-test=set-row]').nth(1).waitFor({ state: 'detached' });

  // Fertig: kein hängender nächster Satz mehr; "+ Set" öffnet wieder
  await bench.locator('[data-test=complete-block]').click();
  await bench.locator('[data-test=ghost-row]').waitFor({ state: 'detached' });
  await bench.locator('[data-test=reopen-block]').click();
  await bench.locator('[data-test=ghost-row]').waitFor();

  // Menü der mittleren Übung liegt über allen Blöcken
  await page.click('[data-block="63"] button[aria-label="Exercise options"]');
  await page.click('[data-test=sheet-remove]');
  await page.waitForSelector('[data-block="63"]', { state: 'detached' });
  assert.equal(await page.locator('[data-block]').count(), 2);

  await page.click('[data-test=finish-workout]');
  await saveWorkout(page);
  const [w] = await api('GET', '/api/workouts/history', token);
  assert.deepEqual(w.sets.map((s) => [s.exerciseId, s.weight, s.reps, s.rpe]), [[1, 80, 5, 8]]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('strength goal: set in the plan tab, synced, next session prefilled from it', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `goal_${Date.now()}`);

  await openPlan(page, 'goals');
  await page.click('[data-test=goal-new]');
  await page.fill('[data-test=goal-search]', 'bench press');
  await page.click('[data-goal-pick="1"]');
  await page.fill('[data-test=goal-weight]', '100');
  await page.fill('[data-test=goal-start]', '90');
  await page.waitForSelector('[data-test=goal-preview] >> text=Start: 3×5 @ 72.5 kg');
  await page.click('[data-test=goal-save]');
  await page.waitForSelector('[data-goal="1"] >> text=100 kg 1RM');
  const goals = await api('GET', '/api/goals', token);
  assert.deepEqual(goals.map((g) => [g.exerciseId, g.targetWeight, g.targetReps, g.startE1RM]), [[1, 100, 1, 90]]);

  // Die Einheit übernimmt die Vorgabe des Ziels
  await page.click('nav >> text=HOME');
  await page.click('[data-test=start-empty]');
  await page.fill('[data-test=picker-search]', 'bench press');
  await page.click('[role=option]:has-text("Bench Press") >> nth=0');
  await page.click('[data-test=picker-add]');
  const bench = page.locator('[data-block="1"]');
  await bench.locator('[data-test=block-goal]').waitFor();
  assert.equal(await bench.locator('[data-test=ghost-weight]').inputValue(), '72.5');
  assert.equal(await bench.locator('[data-test=ghost-reps]').inputValue(), '5');
  assert.deepEqual(errors, []);
  await context.close();
});

test('hamstring rehab: phase 1 template starts with Askling Extender, bodyweight ghost and isometric hold', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `rehab_${Date.now()}`);

  await openPlan(page, 'library');
  await page.click('button[role=radio]:text-is("Field & prevention")');
  await page.waitForSelector('[data-template=hamstring-rehab-2]');
  await page.waitForSelector('[data-template=hamstring-rehab-3]');
  await page.click('[data-template=hamstring-rehab-1] >> button:text-is("Start")');
  await page.waitForSelector('[data-test=plan-week-title] >> text=Week 1 of');
  const [program] = await api('GET', '/api/programs', token);
  assert.equal(program.goal, 'Rehab');
  assert.deepEqual(program.days.map((d) => d.name), ['Strength', 'Bike + Extender']);

  await page.click('[data-test=plan-start]');
  const extender = page.locator('[data-block="258"]');
  await extender.locator('text=Slowly, stop before pain').waitFor();
  assert.equal(await extender.locator('[data-test=ghost-weight]').inputValue(), '0', 'bodyweight starts at 0 kg');
  assert.equal(await extender.locator('[data-test=ghost-reps]').inputValue(), '12');
  await extender.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  await extender.locator('[data-test=set-row]').waitFor();
  await page.waitForSelector('[data-block="261"] input[aria-label="s"]');
  assert.equal(await page.locator('[data-block="261"] input[aria-label="s"]').inputValue(), '30');
  assert.deepEqual(errors, []);
  await context.close();
});

test('gym extras: comma decimals, drag & drop order, hold timer for planks, replace an exercise without a ball', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `extras_${Date.now()}`);

  await page.click('[data-test=start-empty]');
  for (const [query, name] of [['bench press', 'Bench Press'], ['plank', 'Plank'], ['passing', 'Passing Drill']]) {
    await page.fill('[data-test=picker-search]', query);
    await page.click(`[role=option]:has-text("${name}") >> nth=0`);
  }
  await page.click('[data-test=picker-add]');
  const order = () => page.$$eval('[data-block]', (els) => els.map((e) => Number(e.getAttribute('data-block'))));
  await page.waitForSelector('[data-block="238"]'); // Einheit gleitet herein (Übergang)
  assert.deepEqual(await order(), [1, 47, 238]);

  // iPhone-Tastatur hat nur ein Komma: "72,5" bleibt beim Tippen stehen und wird als 72.5 geloggt
  const bench = page.locator('[data-block="1"]');
  await bench.locator('[data-test=ghost-weight]').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('72,5');
  assert.equal(await bench.locator('[data-test=ghost-weight]').inputValue(), '72,5');
  await bench.locator('[data-test=ghost-reps]').fill('6');
  await bench.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  await bench.locator('[data-test=set-row]:has-text("72.5")').waitFor();

  // Drag & drop: die Planke über das Bankdrücken ziehen
  const handle = page.locator('[data-block="47"] [data-test=drag-handle]');
  const from = await handle.boundingBox();
  const to = await page.locator('[data-block="1"]').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 10, { steps: 15 });
  // Nach oben: die Karte folgt dem Finger (früher setzte die Listen-Animation die Verschiebung zurück)
  const dy = await page.$eval('[data-block="47"] > div', (el) => new DOMMatrix(getComputedStyle(el).transform).m42);
  assert.ok(dy < -40, `card follows the finger upwards (dy=${dy})`);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-block]')?.getAttribute('data-block') === '47');
  assert.deepEqual(await order(), [47, 1, 238]);
  // Letzte Übung zwei Plätze nach oben, dann wieder nach unten (alle drei Karten müssen dafür sichtbar sein)
  await page.setViewportSize({ width: 420, height: 1100 });
  const last = await page.locator('[data-block="238"] [data-test=drag-handle]').boundingBox();
  const first = await page.locator('[data-block="47"]').boundingBox();
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2, first.y + 5, { steps: 20 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-block]')?.getAttribute('data-block') === '238');
  assert.deepEqual(await order(), [238, 47, 1]);
  const top = await page.locator('[data-block="238"] [data-test=drag-handle]').boundingBox();
  const bottom = await page.locator('[data-block="1"]').boundingBox();
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2);
  await page.mouse.down();
  await page.mouse.move(top.x + top.width / 2, bottom.y + bottom.height - 5, { steps: 20 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-block]:last-of-type')?.getAttribute('data-block') === '238');
  assert.deepEqual(await order(), [47, 1, 238]);

  // Timer für Zeit-Übungen: 3-2-1, dann läuft die Uhr; "Fertig" loggt die gehaltene Zeit
  const plank = page.locator('[data-block="47"]');
  await plank.locator('input[aria-label="s"]').fill('30');
  await plank.locator('[data-test=start-hold]').click();
  await page.waitForSelector('[data-test=hold-timer]');
  // +15 s, aus Versehen abgebrochen, zurückgeholt (pausiert), weiter
  await page.click('[data-test=hold-plus]');
  await page.click('[data-test=hold-cancel]');
  await page.waitForSelector('[data-test=hold-timer]', { state: 'detached' });
  await page.click('[role=status]:has-text("Plank: timer closed") [data-test=toast-action]');
  await page.click('[data-test=hold-timer] button:has-text("Resume")');
  await page.waitForTimeout(4600);
  assert.match(await page.textContent('[data-test=hold-timer]'), /of 45 s/);
  await page.click('[data-test=hold-done]');
  await page.waitForSelector('[data-test=hold-timer]', { state: 'detached' });
  await plank.locator('[data-test=set-row]').waitFor();
  const held = Number(await plank.locator('[data-test=set-row] span.text-base').last().innerText());
  assert.ok(held >= 1 && held <= 10, `held ${held} s`);
  await page.click('button[aria-label="Stop timer"]').catch(() => {});

  // Kein Ball da: Übung ersetzen -> passende Vorschläge ohne Ball
  await page.click('[data-block="238"] button[aria-label="Exercise options"]');
  await page.click('[data-test=sheet-replace]');
  const suggestion = page.locator('[data-replace]').first();
  await suggestion.waitFor();
  const replacement = Number(await suggestion.getAttribute('data-replace'));
  await suggestion.click();
  await page.waitForSelector('[data-block="238"]', { state: 'detached' });
  await page.waitForSelector(`[data-block="${replacement}"]`);
  assert.deepEqual(await order(), [47, 1, replacement]);

  await page.click('[data-test=finish-workout]');
  await page.waitForSelector('[data-test=finish-recovery]');
  await page.click('button:has-text("Save workout")');
  await page.waitForSelector('[data-test=summary-recovery] >> text=Upper body');
  await page.click('[data-test=summary-done]');
  const [w] = await api('GET', '/api/workouts/history', token);
  assert.deepEqual(w.sets.map((s) => [s.exerciseId, s.weight ?? null, s.reps ?? null]).filter((x) => x[0] === 1), [[1, 72.5, 6]]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('offline at the gym: create a custom exercise without internet, it syncs with the workout later', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `gymoffline_${Date.now()}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await context.setOffline(true);
  await page.waitForSelector('text=Offline');

  await openCatalog(page);
  await page.fill('input[type=search]', 'Box Landmine Press');
  await page.click('text=Create "Box Landmine Press"');
  await page.click('button:has-text("Create & log")');
  await page.waitForSelector('button:has-text("Log set")');
  await page.fill('#in-weight', '27,5');
  await page.fill('#in-reps', '8');
  await page.click('button:has-text("Log set")');
  await finishWorkout(page);
  await page.waitForSelector('text=Pending sync');
  assert.equal((await api('GET', '/api/workouts/history', token)).length, 0);

  await context.setOffline(false);
  await page.waitForSelector('text=Pending sync', { state: 'detached', timeout: 15000 });
  const custom = (await api('GET', '/api/exercises', token)).find((e) => e.name === 'Box Landmine Press');
  assert.ok(custom && custom.id > 0, 'custom exercise created on the server');
  const history = await api('GET', '/api/workouts/history', token);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].sets.map((s) => [s.exerciseId, s.weight, s.reps]), [[custom.id, 27.5, 8]]);
  assert.deepEqual(errors, []);
  await context.close();
});

test('coach + plan for me: 4 answers start a program with a week plan around the match day', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `coach_${Date.now()}`);

  // Ohne Plan: der Coach bietet "Plan für mich" an
  await page.waitForSelector('[data-test=coach-card]');
  await page.click('[data-test=coach-build]');
  await page.waitForSelector('[data-test=plan-builder]');
  await page.click('[data-focus=football]');
  await page.click('[data-days="3"]');
  await page.click('[data-match="6"]');
  const first = page.locator('[data-choice]').first();
  await first.waitFor();
  const key = await first.getAttribute('data-choice');
  await first.locator('[data-start-choice]').click();
  await page.waitForSelector('[data-test=plan-builder]', { state: 'detached' });

  const deadline = Date.now() + 8000;
  let program;
  while (Date.now() < deadline) {
    [program] = await api('GET', '/api/programs', token);
    if (program?.matchDays) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(program.templateKey, key);
  assert.equal(program.matchDays, 64, 'Sunday is the match day');
  assert.equal(program.trainingDays & 32, 0, 'no training the day before the match');
  assert.equal(program.trainingDays & 64, 0);
  assert.ok(program.trainingDays > 0);

  // Wochenplan im Plan-Tab bearbeiten: Montag umschalten und speichern
  await openPlan(page, 'program');
  await page.waitForSelector('[data-test=week-schedule]');
  await page.click('[data-test=schedule-edit]');
  const monday = page.locator('[data-test=week-schedule] [data-day="0"]');
  const before = program.trainingDays & 1;
  await monday.click();
  if (before) await monday.click(); // Training -> Spiel -> Ruhe
  await page.click('[data-test=schedule-save]');
  await page.waitForSelector('[data-test=schedule-today]');
  const deadline2 = Date.now() + 5000;
  let updated;
  while (Date.now() < deadline2) {
    [updated] = await api('GET', '/api/programs', token);
    if ((updated.trainingDays & 1) !== before) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.notEqual(updated.trainingDays & 1, before, 'Monday toggled');
  assert.equal(updated.matchDays, 64);

  // Start-Screen: Coach mit Empfehlung
  await page.click('nav >> text=HOME');
  const kind = await page.getAttribute('[data-test=coach-card]', 'data-coach');
  assert.ok(['train', 'light', 'rest', 'match'].includes(kind), kind);
  assert.deepEqual(errors, []);
  await context.close();
});

test('app icon: Halloween icon for the home screen and tab, remembered per device', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `icon_${Date.now()}`);
  const touch = () => page.getAttribute('link[rel="apple-touch-icon"]', 'href');
  await openSettings(page, 'look');
  await page.click('[data-icon-option=halloween]');
  await page.waitForFunction(() => document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')?.includes('halloween'));
  assert.equal(await page.getAttribute('link[rel="icon"][type="image/svg+xml"]', 'href'), '/brand/icon-halloween.svg');
  assert.match(await page.innerText('[data-test=icon-hint]'), /Add to Home Screen/);
  // Vorschaubilder laden wirklich (SVG mit richtigem Content-Type)
  await page.waitForFunction(() => [...document.querySelectorAll('[data-icon-option] img')].every((i) => i.complete && i.naturalWidth > 0));
  // Die Datei gibt es wirklich (sonst nähme iOS ein leeres Symbol)
  const res = await page.request.get(new URL(await touch(), page.url()).href);
  assert.equal(res.status(), 200);
  assert.equal(res.headers()['content-type'], 'image/png');
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  assert.equal(await touch(), '/brand/apple-touch-icon-halloween.png');
  await openSettings(page, 'look');
  await page.click('[data-icon-option=default]');
  await page.waitForFunction(() => document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') === '/apple-touch-icon.png');
  assert.deepEqual(errors, []);
  await context.close();
});

test('today follows the weekday, coach replaces the plan day (no double day), pain per exercise in the workout', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `today_${Date.now()}`);
  const now = new Date();
  const wd = (now.getDay() + 6) % 7;
  const prevWd = (wd + 5) % 7; // zwei Tage vorher: zweiter Trainingstag
  const short = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const program = await api('POST', '/api/programs', token, {
    name: 'Weekly', goal: 'Strength', weeks: 6,
    days: [
      { name: `Day early (${short[prevWd]})`, exercises: [{ exerciseId: 1, sets: 3, repsMin: 5, repsMax: 5 }] },
      { name: `Day today (${short[wd]})`, exercises: [{ exerciseId: 1, sets: 2, repsMin: 8, repsMax: 8 }] },
    ],
  });
  await api('PUT', `/api/programs/${program.id}/schedule`, token, { trainingDays: (1 << wd) | (1 << prevWd), matchDays: 0 });
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');

  // Heute laut Wochentag (nicht stur der erste Tag der Reihe)
  await page.waitForSelector('[data-test=today-title] >> text="Day today"'); // Wochentag in Klammern steht nicht in der Überschrift
  await page.waitForSelector('[data-test=start-plan].today-cta');

  // Coach ersetzt den heutigen Plan-Tag: Karte sagt "ersetzt", kein Doppeltag; nach dem Übernehmen Bestätigung + Kalender
  await page.click('[data-test=coach-ask]');
  await page.fill('[data-test=ai-input]', 'Please replace today with something lighter');
  await page.click('[data-test=ai-send]');
  const card = page.locator('[data-action=session]');
  await card.waitFor();
  await card.locator('[data-test=ai-session-kind] >> text=replaces').waitFor();
  await card.locator('[data-test=ai-action-apply]').click();
  await card.locator('[data-test=ai-action-apply] >> text=In your calendar').waitFor();
  await page.waitForSelector('text=replaces the plan day (');
  const saved = await waitFor(async () => (await api('GET', '/api/planned', token)).find((p) => p.replacesPlan));
  assert.equal(saved.title, 'Lighter legs');
  await card.locator('[data-test=ai-session-open]').click();
  await page.waitForSelector('[data-test=calendar-replaced]');
  await page.waitForSelector('[data-test=calendar-plan-day] >> text=Day today');

  // Start: die Ersatz-Einheit ist der Haupt-Knopf; "Plan-Tag wiederherstellen" macht es rückgängig
  await page.click('nav >> text=HOME');
  await page.waitForSelector('[data-test=start-replacement]');
  await page.waitForSelector('[data-test=today-title] >> text=Lighter legs');
  assert.equal(await page.locator('[data-test=start-plan]').count(), 0);
  await page.click('[data-test=replacement-undo]');
  await page.waitForSelector('[data-test=today-title] >> text="Day today"');

  // Schmerz an der Übung: Chip -> Skala -> gespeichert, im Verlauf sichtbar
  await page.click('[data-test=start-plan]');
  await page.waitForSelector('[data-test=finish-workout]');
  const block = page.locator('[data-block="1"]');
  await block.locator('[data-test=block-pain]').click();
  await page.click('[data-test=note-sheet] [data-pain="4"]');
  await page.waitForSelector('[data-test=exnote-pain-hint] >> text=Careful');
  await page.click('[data-test=exnote-save]');
  await page.waitForSelector('[data-test=note-sheet]', { state: 'detached' });
  await block.locator('[data-test=block-pain] >> text=pain 4/10').waitFor();
  await block.locator('[data-test=ghost-weight]').fill('60');
  await block.locator('[data-test=ghost-reps]').fill('8');
  await block.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  await page.click('[data-test=finish-workout]');
  await saveWorkout(page);
  const w = await waitFor(async () => (await api('GET', '/api/workouts/history', token))[0]);
  assert.equal(w.exerciseNotes[0].pain, 4);

  // Erledigt -> der Plan zeigt den nächsten Trainingstag mit Datum
  await page.click('nav >> text=HOME');
  await page.waitForSelector('[data-test=start-plan] >> text=Day early');
  assert.match((await page.textContent('[data-test=plan-kicker]')).trim(), /in your plan$/);

  assert.deepEqual(errors, []);
  await context.close();
});

test('AI coach: chat with context and history, errors with retry, plan from the AI saved with week plan', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `ai_${Date.now()}`);

  // Chat: Vorschlag antippen -> Antwort mit Kontext (Wochenplan) und Verlauf
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  await page.click('[data-suggestion=today]');
  await page.waitForSelector('[data-role=assistant] >> text=Mock coach (en, quick)');
  assert.match(await page.innerText('[data-test=ai-remaining]'), /59 quick or 14 thorough/);
  // Verbrauch in einfachen Worten; gründlich gilt nur für eine Frage
  await page.click('[data-test=ai-remaining]');
  await page.waitForSelector('[data-test=ai-usage-used] >> text=Used today: 1 of 60 points');
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'ai-usage.png') });
  await page.click('[data-test=ai-remaining]');
  await page.waitForSelector('[data-test=ai-usage]', { state: 'detached' });
  await page.fill('[data-test=ai-input]', 'And tomorrow?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-role=assistant] >> text=History: 2 messages');

  // Fehler -> Hinweis + "Erneut versuchen" schickt die Frage ohne Duplikat nochmal
  await page.fill('[data-test=ai-input]', 'please fail');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-error=ai_busy]');
  assert.equal(await page.locator('[data-role=user]').count(), 3);

  // Gemeinsames Budget leer: verständlicher Hinweis, kein "Erneut versuchen" (hilft nicht)
  await page.fill('[data-test=ai-input]', 'budget empty');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-error=ai_budget]');
  assert.equal(await page.locator('[data-test=ai-retry]').count(), 0);

  // Verlauf bleibt nach Neuladen (lokal), Abmelden löscht ihn
  await page.reload();
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-role=assistant] >> text=History: 2 messages');
  await page.click('[aria-label=Close] >> nth=-1');
  await page.waitForSelector('[data-test=ai-chat]', { state: 'detached' });

  // Plan von der KI: Antworten + Hinweis -> Vorschau -> speichern & starten (mit Wochenplan um den Spieltag)
  await page.click('[data-test=coach-build]');
  await page.waitForSelector('[data-test=plan-builder]');
  await page.click('[data-days="3"]');
  await page.click('[data-match="6"]');
  await page.fill('[data-test=ai-plan-notes]', 'Hamstring strain in August');
  await page.click('[data-test=ai-plan-generate]');
  await page.waitForSelector('[data-test=ai-plan-name] >> text=AI Football Plan');
  await page.waitForSelector('[data-test=ai-plan] >> text=Notes: Hamstring strain in August');
  await page.click('[data-test=ai-plan-accept]');
  await page.waitForSelector('[data-test=plan-builder]', { state: 'detached' });
  let program;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    [program] = await api('GET', '/api/programs', token);
    if (program?.matchDays) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(program.name, 'AI Football Plan');
  assert.equal(program.isActive, true);
  assert.equal(program.days.length, 3);
  assert.equal(program.matchDays, 64);
  assert.equal(program.trainingDays & 32, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('AI coach pro: athlete profile, thorough mode with proposal cards, AI analysis', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `aipro_${Date.now()}`);

  // Sportler-Profil über die Einstellungen
  await openSettings(page, 'profile');
  await page.click('[data-test=settings-profile]');
  await page.waitForSelector('[data-test=athlete-profile]');
  await page.click('[data-position=winger]');
  await page.fill('[data-test=profile-height]', '180');
  await page.fill('[data-test=profile-weight]', '76,5');
  await page.fill('[data-test=profile-injuries]', 'Hamstring strain in August');
  await page.click('[data-test=profile-save]');
  await page.waitForSelector('[data-test=athlete-profile]', { state: 'detached' });
  const profile = await api('GET', '/api/profile/athlete', token);
  assert.equal(profile.position, 'winger');
  assert.equal(profile.weightKg, 76.5);
  assert.equal(profile.injuries, 'Hamstring strain in August');
  await page.keyboard.press('Escape');
  await page.click('[aria-label=Close] >> nth=0').catch(() => {});

  // Gründlicher Modus: Antwort mit Vorschlags-Karten (Ziel, Plan) - gespeichert erst per Knopf
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  assert.equal(await page.locator('[data-test=ai-profile-hint]').count(), 0);
  await page.click('[data-test=ai-mode-deep]');
  await page.fill('[data-test=ai-input]', 'Give me a goal and a plan');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-role=assistant] >> text=Mock coach (en, deep)');
  await page.waitForSelector('[data-role=assistant] >> text=Position: winger');
  assert.equal(await page.getAttribute('[data-test=ai-mode-quick]', 'aria-checked'), 'true', 'thorough applies to one question only');
  assert.equal((await api('GET', '/api/goals', token)).length, 0, 'nothing saved before confirming');
  await page.click('[data-action=goal] [data-test=ai-action-apply]');
  await page.waitForSelector('[data-action=goal] >> text=Saved');
  const [goal] = await api('GET', '/api/goals', token);
  assert.equal(goal.exerciseId, 1);
  assert.equal(goal.targetWeight, 95);
  assert.equal(goal.targetReps, 3);

  await page.click('[data-action=program] [data-test=ai-action-apply]');
  await page.waitForSelector('[data-action=program] >> text=Saved');
  let [program] = await api('GET', '/api/programs', token);
  assert.equal(program.name, 'Chat Plan');
  assert.equal(program.isActive, true);

  // Wochenplan-Karte gilt für das aktive Programm
  await page.fill('[data-test=ai-input]', 'Change my week plan');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-action=schedule]');
  await page.click('[data-action=schedule] [data-test=ai-action-apply]');
  await page.waitForSelector('[data-action=schedule] >> text=Saved');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    [program] = await api('GET', '/api/programs', token);
    if (program.matchDays === 64) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(program.matchDays, 64);
  assert.equal(program.trainingDays, 1 | 4 | 16);
  await page.click('[aria-label=Close] >> nth=-1');

  // KI-Analyse im Datenbereich
  await page.click('nav >> text=DATA');
  await openData(page, 'ai');
  await page.click('[data-test=ai-analysis-full]');
  await page.waitForSelector('[data-test=ai-report-headline] >> text=Strength is rising');
  assert.equal(await page.locator('[data-status=risk]').count(), 1);
  // Bleibt nach Neuladen, "Besprechen" öffnet den Chat im gründlichen Modus
  await page.reload();
  await page.click('nav >> text=DATA');
  await openData(page, 'ai');
  await page.waitForSelector('[data-test=ai-report]');
  await page.click('[data-test=ai-discuss]');
  await page.waitForSelector('[data-test=ai-chat] [data-role=assistant] >> text=Mock coach (en, deep)');
  assert.deepEqual(errors, []);
  await context.close();
});

test('AI coach expert: edits the plan in chat with a day-by-day diff, retries a dropped request, structured long answers', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `aiexp_${Date.now()}`);
  const created = await api('POST', '/api/programs', token, { name: 'Speed Block', goal: 'Speed', weeks: 6, days: [
    { name: 'Day A', exercises: [{ exerciseId: 1, sets: 4, repsMin: 5, repsMax: 5 }, { exerciseId: 12, sets: 6, distance: 30 }] },
    { name: 'Day B', exercises: [{ exerciseId: 50, sets: 3, repsMin: 5, repsMax: 5 }, { exerciseId: 12, sets: 4, distance: 20 }] },
  ] });
  const [dayA, dayB] = created.days;
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');

  // Die erste Anfrage reißt ab (Funkloch nach dem Aufwachen) - die App wiederholt selbst, kein "kein Internet"
  let calls = 0;
  await page.route('**/api/ai/ask', (route) => (calls++ === 0 ? route.abort('connectionreset') : route.continue()));
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  await page.click('[data-test=ai-mode-deep]');
  await page.fill('[data-test=ai-input]', 'Change my plan and explain it long');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-role=assistant] >> text=Mock coach (en, deep)');
  assert.equal(calls, 2);
  assert.equal(await page.locator('[data-error]').count(), 0);
  await page.unroute('**/api/ai/ask');

  // Lange Antwort vollständig und gegliedert (Überschriften, nummerierte Schritte, kein Markdown)
  const answer = page.locator('[data-role=assistant] [data-test=ai-text]').last();
  assert.equal(await answer.locator('[role=heading]').count(), 2);
  assert.equal(await answer.locator('ol > li').count(), 3);
  const text = await answer.innerText();
  assert.match(text, /End of answer\.\s*$/);
  assert.doesNotMatch(text, /\*\*/);

  // Plan-Änderung als Karte mit Vergleich pro Tag - gespeichert erst per Knopf
  const card = page.locator('[data-action=programUpdate]');
  await card.waitFor();
  assert.match(await card.innerText(), /Speed Block/);
  assert.equal(await card.locator('[data-diff=changed]').count(), 2);
  assert.equal(await card.locator('[data-diff=new]').count(), 1);
  assert.match(await card.locator('[data-diff=changed]').first().innerText(), /Bench Press: 4×5 → 5×5 · leave 2 in the tank/);
  assert.match(await card.locator('[data-diff=changed]').nth(1).innerText(), /Running \/ Sprints 4×20 m/);
  let [program] = await api('GET', '/api/programs', token);
  assert.equal(program.days.length, 2, 'nothing changed before confirming');

  await card.locator('[data-test=ai-action-apply]').click();
  await card.locator('text=Saved').waitFor();
  // Vergleich bleibt nach dem Speichern sichtbar (nicht alles "unverändert")
  assert.equal(await card.locator('[data-diff=changed]').count(), 2);
  [program] = await api('GET', '/api/programs', token);
  assert.equal(program.days.length, 3);
  assert.equal(program.days[0].id, dayA.id, 'existing days keep their id - history stays linked');
  assert.equal(program.days[1].id, dayB.id);
  assert.equal(program.days[0].exercises[0].sets, 5);
  assert.equal(program.days[0].exercises[0].targetRpe, 8);
  assert.equal(program.days[1].exercises.length, 1);
  assert.equal(program.days[2].name, 'Recovery');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Motion: page stays put under sheets, pull down to close, long-press shortcuts, hold to confirm', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `motion_${Date.now()}`);
  const locked = () => page.evaluate(() => document.documentElement.hasAttribute('data-scroll-locked'));
  const dialogs = () => page.locator('[aria-modal="true"]').count();
  // Codes-Dialog der Registrierung ist zu -> Seite wieder frei
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-scroll-locked'));

  // Katalog-Karte gedrückt halten -> Technik/Info statt Satz-Dialog; die Seite darunter bleibt stehen
  await openCatalog(page);
  const card = page.locator('[data-ex="1"]');
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  await page.waitForTimeout(300); // Karten außerhalb des Bildschirms werden erst beim Näherkommen gerendert
  const y0 = await page.evaluate(() => window.scrollY);
  assert.ok(y0 > 100, `page scrolled (${y0})`);
  const box = await card.boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForSelector('[data-test=exercise-info]', { timeout: 2000 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.equal(await dialogs(), 1, 'only the info sheet, no set dialog');
  assert.equal(await locked(), true);
  // Body fixiert an der alten Stelle: optisch unverändert, iOS kann die Seite beim Tippen nicht verschieben
  assert.deepEqual(await page.evaluate(() => [document.body.style.position, document.body.style.top]), ['fixed', `-${y0}px`], 'page stays where it was (no jump to the top)');

  // Nach unten ziehen schließt; danach steht die Seite wieder an derselben Stelle
  const sheet = page.locator('[data-test=exercise-info]');
  await page.waitForTimeout(500); // Einblenden abwarten
  let b = await sheet.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 380, { steps: 12 });
  await page.mouse.up();
  await sheet.waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-scroll-locked'));
  assert.equal(await page.evaluate(() => window.scrollY), y0);

  // Kurz angezogen federt zurück und bleibt offen
  await page.click('[data-test=coach-ask]');
  const chat = page.locator('[data-test=ai-chat]');
  await chat.waitFor();
  await page.waitForTimeout(500);
  b = await chat.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 50, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  assert.equal(await chat.count(), 1);
  assert.equal(await chat.evaluate((el) => el.style.transform), '');

  // Chat löschen nur per Gedrückthalten (Ring); kurzes Tippen zeigt nur den Hinweis
  await page.fill('[data-test=ai-input]', 'Quick question');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-role=assistant]');
  await page.click('[data-test=ai-clear]');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('[data-role=assistant]').count(), 1, 'a tap does not delete');
  await page.locator('[data-test=ai-clear]').hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.waitForSelector('[data-role=assistant]', { state: 'detached' });
  await page.keyboard.press('Escape');
  await chat.waitFor({ state: 'detached' });

  // Tab-Marker gleitet mit
  await page.click('[role=tab] >> text=Plan');
  await page.waitForFunction(() => document.querySelector('.tab-indicator')?.style.transform.includes('200%'));
  await page.click('[role=tab] >> text=Training');
  await page.click('[data-test=open-catalog]');

  // Einheit: Satz loggen -> Zeile leuchtet auf; Übungstitel gedrückt halten -> Aktions-Menü
  await page.click('[data-add="1"]');
  await page.waitForSelector('[data-test=workout]');
  await page.fill('[data-test=ghost-weight]', '60');
  await page.fill('[data-test=ghost-reps]', '5');
  await page.click('[data-test=log-ghost]');
  await page.waitForSelector('[data-test=set-row].set-pop, [data-test=set-row].set-pr');
  const title = page.locator('[data-test=block-title]').first();
  const tb = await title.boundingBox();
  await page.mouse.move(tb.x + 20, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.waitForSelector('[data-test=block-sheet]', { timeout: 2000 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.equal(await dialogs(), 1, 'menu only, no set dialog');
  await page.click('[data-test=block-sheet]', { position: { x: 10, y: 10 } });
  await page.waitForSelector('[data-test=block-sheet]', { state: 'detached' });

  // Verwerfen: Tippen = Hinweis, Tastatur = Rückfrage, Halten = verworfen
  const discard = page.locator('[data-test=discard-session]');
  await discard.click();
  await page.waitForSelector('[data-test=discard-session] >> text=Hold to confirm');
  assert.equal(await page.locator('[data-test=workout]').count(), 1);
  await discard.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[role=alertdialog]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[role=alertdialog]', { state: 'detached' });
  await discard.hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.waitForSelector('[data-test=workout]', { state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('AI coach memory: remembers from the chat with undo, athlete manages it, it outlives the chat', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `mem_${Date.now()}`);
  const hold = async (selector) => {
    await page.locator(selector).hover();
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    await page.waitForTimeout(150); // ein Mensch tippt nicht schneller erneut
  };

  // Der Coach merkt sich etwas -> Hinweis unter der Antwort, Zähler am Gedächtnis-Knopf, Eintrag im Konto
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  await page.fill('[data-test=ai-input]', 'Remember that I play every Sunday at 11');
  await page.click('[data-test=ai-send]');
  const note = page.locator('[data-test=memory-notes] [data-memory-action=saved]');
  await note.waitFor();
  assert.match(await note.innerText(), /Remembered:\s*I play every Sunday at 11/);
  await page.waitForFunction(() => document.querySelector('[data-test=ai-memory]')?.getAttribute('aria-label') === 'Coach memory · 1');
  let list = await api('GET', '/api/ai/memory', token);
  assert.deepEqual(list.map((m) => [m.category, m.source]), [['schedule', 'ai']]);

  // Rückgängig unter der zweiten Notiz
  await page.fill('[data-test=ai-input]', 'Remember that my left knee hurts after deep squats');
  await page.click('[data-test=ai-send]');
  await page.locator('[data-test=memory-undo]').nth(1).click();
  await page.waitForSelector('[data-memory-action=undone]');
  assert.equal((await api('GET', '/api/ai/memory', token)).length, 1);

  // Gedächtnis: nach Themen, selbst ergänzen, bearbeiten, löschen
  await page.click('[data-test=ai-memory]');
  const sheet = page.locator('[data-test=coach-memory]');
  await sheet.waitFor();
  await sheet.locator('[data-category=schedule] >> text=I play every Sunday at 11').waitFor();
  await page.fill('[data-test=memory-input]', 'Prefers training in the morning');
  await page.selectOption('[data-test=memory-category]', 'preference');
  await page.click('[data-test=memory-submit]');
  await sheet.locator('[data-category=preference] >> text=Prefers training in the morning').waitFor();
  list = await api('GET', '/api/ai/memory', token);
  const pref = list.find((m) => m.category === 'preference');
  assert.equal(pref.source, 'user');
  await sheet.locator(`[data-memory="${pref.id}"] [data-test=memory-edit]`).click();
  await page.fill('[data-test=memory-edit-input]', 'Prefers training at 7 am');
  await page.click('[data-test=memory-edit-save]');
  await sheet.locator('text=Prefers training at 7 am').waitFor();
  assert.equal((await api('GET', '/api/ai/memory', token)).find((m) => m.id === pref.id).content, 'Prefers training at 7 am');
  await sheet.locator(`[data-memory="${pref.id}"] [data-test=memory-delete]`).click();
  await sheet.locator(`[data-memory="${pref.id}"]`).waitFor({ state: 'detached' });
  await sheet.locator('button[aria-label=Close]').click();
  await sheet.waitFor({ state: 'detached' });

  // Chat löschen: der Verlauf ist weg, das Gedächtnis bleibt im Konto
  await hold('[data-test=ai-clear]');
  await page.waitForSelector('[data-role=assistant]', { state: 'detached' });
  await page.fill('[data-test=ai-input]', 'What do you know about me?');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-role=assistant] >> text=Memory: 1 entries');

  // Alles löschen nur per Gedrückthalten
  await page.click('[data-test=ai-memory]');
  await sheet.waitFor();
  await hold('[data-test=memory-clear]');
  await sheet.locator('[data-test=memory-empty]').waitFor();
  assert.equal((await api('GET', '/api/ai/memory', token)).length, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Halloween theme: decorations are behind the content and never block taps', async () => {
  const { page, errors, context } = await newPage();
  await context.addInitScript(() => { if (!localStorage.getItem('sprintlog:appearance')) localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: 'halloween', scheme: 'dark' })); });
  await register(page, `hw_${Date.now()}`);
  await page.waitForSelector('[data-test=halloween-decor]');
  await page.waitForSelector('[data-test=start-panel] .hw-spider');
  // Deko fängt nichts ab: weder in der Netz-Ecke noch an der Spinne landet ein Tipp auf ihr
  assert.equal(await page.evaluate(() => !!document.elementFromPoint(6, 6)?.closest('.hw-decor')), false);
  const spider = await page.locator('.hw-spider').boundingBox();
  // Unter der Spinne liegt Inhalt des Startbereichs - getroffen wird der Inhalt, nie die Deko
  const hit = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return { decor: !!el?.closest('.hw-decor'), inStart: !!el?.closest('[data-test=start-panel]') }; }, [spider.x + spider.width / 2, spider.y + spider.height * 0.7]);
  assert.deepEqual(hit, { decor: false, inStart: true });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.hw-decor')).pointerEvents), 'none');
  // Anderes Theme -> Deko verschwindet
  await page.evaluate(() => { localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: 'pitch', scheme: 'dark' })); });
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  assert.equal(await page.locator('[data-test=halloween-decor]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Stability: switching Gym/Field keeps the page alive, Escape closes every sheet', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `stab_${Date.now()}`);
  // Hin und her wie beim Absturz auf dem iPhone: Bereich bleibt gemountet (kein Übergang über den ganzen Katalog), keine Fehler
  await openCatalog(page);
  const marker = await page.evaluate(() => { const c = document.querySelector('[data-test=training-start]'); c.dataset.probe = 'kept'; return true; });
  assert.ok(marker);
  for (let i = 0; i < 10; i++) {
    await page.click('[data-area=Football]');
    await page.click('[data-area=Gym]');
  }
  await page.waitForSelector('[data-test=training-start]');
  assert.equal(await page.getAttribute('[data-test=training-start]', 'data-probe'), 'kept', 'training area not remounted on Gym/Field switch');

  const sheets = () => page.locator('[aria-modal="true"]').count();
  // Übungsauswahl (Picker) und Zusammenfassung haben keinen eigenen Tastatur-Handler - Escape schließt sie trotzdem
  await page.click('[data-add="1"]');
  await page.click('[data-test=add-exercise]');
  await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 0);
  await page.fill('[data-test=ghost-weight]', '50');
  await page.fill('[data-test=ghost-reps]', '5');
  await page.click('[data-test=log-ghost]');
  await page.click('[data-test=finish-workout]');
  await page.click('form[role=dialog] button[type=submit]');
  await page.waitForSelector('[data-test=workout-summary]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=workout-summary]', { state: 'detached' });
  // Planer
  await page.click('[role=tab] >> nth=2');
  await page.click('[data-test=open-builder]');
  await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('[aria-modal="true"]').length === 0);
  assert.equal(await sheets(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Calendar: month grid with load and kinds, browse months and years, open a month from the year view', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `cal_${Date.now()}`);
  const now = new Date();
  const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const day = (y, m, d, h = 18) => new Date(y, m, d, h).toISOString();
  const y = now.getFullYear();
  const m = now.getMonth();
  const set = (n) => Array.from({ length: n }, () => ({ exerciseId: 1, weight: 100, reps: 5, clientId: crypto.randomUUID() }));
  // Dieser Monat: ein starker Halle-Tag und ein Spiel; letztes Jahr: eine Einheit im März
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: day(y, m, 1), workoutType: 'Gym', durationSeconds: 3600, sessionRpe: 8, sets: set(10) });
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: day(y, m, 1, 10), workoutType: 'Match', durationSeconds: 5400, sessionRpe: 8, sets: [] });
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: day(y - 1, 2, 10), workoutType: 'Gym', durationSeconds: 1800, sessionRpe: 6, sets: set(2) });
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.click('[role=tab] >> nth=3');
  await openData(page, 'calendar');
  const cal = page.locator('[data-test=calendar]');
  await cal.waitFor();

  // Monat: Tag 1 stark, mit Punkten für Spiel und Halle; Kennzahlen
  const first = cal.locator(`[data-day="${ym(now)}-01"]`);
  assert.equal(await first.getAttribute('data-level'), '4');
  assert.equal(await first.locator('.cal-dots i').count(), 2);
  assert.equal(await cal.locator('[data-stat=sessions]').innerText(), '2');
  assert.equal(await cal.locator('[data-stat=matches]').innerText(), '1');
  await first.click();
  assert.equal(await cal.locator('[data-test=calendar-workout]').count(), 2);

  // Blättern: zurück, "Heute" bringt zurück; Wischen nach links = nächster Monat
  const title = () => cal.locator('[data-test=calendar-title]').innerText();
  const current = await title();
  await cal.locator('[data-test=calendar-prev]').click();
  await page.waitForFunction((t) => document.querySelector('[data-test=calendar-title]').innerText !== t, current);
  await cal.locator('[data-test=calendar-today]').click();
  await page.waitForFunction((t) => document.querySelector('[data-test=calendar-title]').innerText === t, current);
  const grid = await cal.locator('.cal-swipe').boundingBox();
  await page.mouse.move(grid.x + grid.width - 30, grid.y + 60);
  await page.mouse.down();
  await page.mouse.move(grid.x + 30, grid.y + 70, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction((t) => document.querySelector('[data-test=calendar-title]').innerText !== t, current);

  // Zurück zu heute: Im Dezember liegt der nächste Monat schon im neuen Jahr
  await cal.locator('[data-test=calendar-today]').click();
  await page.waitForFunction((t) => document.querySelector('[data-test=calendar-title]').innerText === t, current);

  // Jahr: Vorjahr hat eine Einheit im März; Mini-Monat öffnet den Monat
  await cal.locator('[data-test=calendar-view-year]').click();
  await cal.locator('[data-test=calendar-prev]').click();
  await page.waitForFunction((yy) => document.querySelector('[data-test=calendar-title]').innerText === String(yy), y - 1);
  assert.equal(await cal.locator('[data-stat=sessions]').innerText(), '1');
  await cal.locator('[data-month="2"]').click();
  await cal.locator(`[data-day="${y - 1}-03-10"]:not([data-level="0"])`).waitFor(); // Stufe relativ zum stärksten Tag
  assert.deepEqual(errors, []);
  await context.close();
});

test('Neon Striker theme: selectable in settings, decor behind content, shot only once per session', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `st_${Date.now()}`);
  await openSettings(page, 'look');
  await page.click('[data-test=other-themes]');
  await page.click('[data-theme-option=striker]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'striker');
  await page.click('[data-test=settings] button[aria-label="Close"]');
  await page.waitForSelector('[data-test=striker-decor]');
  await page.waitForSelector('[data-test=start-panel].st-card');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.st-decor')).pointerEvents), 'none');
  assert.equal(await page.evaluate(() => !!document.elementFromPoint(window.innerWidth - 6, 6)?.closest('.st-decor')), false);
  // Schuss: einmal pro Sitzung (nach dem Neuladen nicht wieder)
  await page.waitForSelector('.st-shot', { timeout: 3000 });
  await page.reload();
  await page.waitForSelector('[data-test=striker-decor]');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.st-shot').count(), 0);
  assert.equal(await page.locator('[data-test=halloween-decor]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Tabs: hold and slide across the main bar; data pages: swipe right and back button return', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `scrub_${Date.now()}`);
  const active = () => page.evaluate(() => [...document.querySelectorAll('[data-test=main-tabs] [role=tab]')].findIndex((b) => b.getAttribute('aria-selected') === 'true'));
  const slide = async (selector, from, to, count, { hold = 0 } = {}) => {
    const box = await page.locator(selector).boundingBox();
    const seg = (box.width - 8) / count;
    const x = (i) => box.x + 4 + seg * (i + 0.5);
    const y = box.y + box.height / 2;
    await page.mouse.move(x(from), y);
    await page.mouse.down();
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.move(x(to), y, { steps: 10 });
    await page.mouse.up();
  };
  // Ziehen von "Home" bis "Data": Wechsel erst beim Loslassen, dann genau einmal
  await slide('[data-test=main-tabs]', 0, 3, 4);
  await page.waitForSelector('[data-test=data-tiles]');
  assert.equal(await active(), 3);
  // Halten ohne Bewegung, dann zurück zu "Training"
  await slide('[data-test=main-tabs]', 3, 1, 4, { hold: 300 });
  await page.waitForFunction(() => document.querySelectorAll('[data-test=main-tabs] [role=tab]')[1].getAttribute('aria-selected') === 'true');
  // Normales Antippen funktioniert danach sofort wieder
  await page.waitForTimeout(150);
  await page.click('[data-test=main-tabs] [role=tab] >> nth=3');
  assert.equal(await active(), 3);

  assert.deepEqual(errors, []);
  await context.close();

  // Wischen braucht Touch: eigenes Gerät mit Touch-Ereignissen über CDP
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const tp = await touch.newPage();
  const terr = [];
  tp.on('pageerror', (e) => terr.push(e.message));
  await register(tp, `swipe_${Date.now()}`);
  await tp.tap('[data-test=main-tabs] [role=tab] >> nth=3');
  await tp.tap('[data-section=overview]');
  await tp.waitForSelector('[data-page=overview]');
  const cdp = await touch.newCDPSession(tp);
  const swipe = async (x1, x2, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + ((x2 - x1) * i) / 8, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const y = (await tp.locator('[data-test=data-page]').boundingBox()).y + 120;
  await swipe(200, 205, y); // Zittern wechselt nichts
  await swipe(320, 100, y); // nach links gibt es nichts
  await tp.waitForTimeout(300);
  assert.equal(await tp.getAttribute('[data-test=data-page]', 'data-page'), 'overview');
  await swipe(80, 320, y); // nach rechts = zurück
  await tp.waitForSelector('[data-test=data-tiles]');
  assert.deepEqual(terr, []);
  await touch.close();
});

test('frame on an iPhone with a notch: both bars stay put, their text stays readable over scrolled content, first text starts 24px below the header', async () => {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const NOTCH = 59; // iPhone mit Dynamic Island, geöffnet vom Home-Bildschirm
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: NOTCH, bottom: 34 } });
  await register(page, `notch_${Date.now()}`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).paddingTop), `${NOTCH}px`, 'the notch is simulated');
  const labContext = await browser.newContext();
  const lab = await labContext.newPage(); // rechnet die Bildpunkte aus, ohne die CSP der App
  const box = async (sel) => page.locator(sel).boundingBox();
  const header = await box('.app-header');
  const nav = await box('.tabbar-wrap');
  assert.equal(header.y, 0, 'glass reaches the top edge');
  assert.equal(Math.round(nav.y + nav.height), 852, 'glass reaches the bottom edge');
  assert.equal(nav.width, 393, 'full width');

  // Schlechtester Bildpunkt hinter den Beschriftungen gegen die Schriftfarbe (Leiste ohne ihren Inhalt fotografiert)
  const worst = async (bar, text) => {
    // Die Schrift blendet beim Tab-Wechsel 0,2 s um: erst danach messen
    const color = await page.evaluate(async (sel) => {
      const el = document.querySelector(sel);
      await Promise.all([el, document.querySelector('.app-header')].flatMap((x) => x.getAnimations()).map((a) => a.finished.catch(() => {})));
      return getComputedStyle(el).color;
    }, text);
    const row = await box(bar);
    await page.evaluate((sel) => { document.querySelector(sel).style.visibility = 'hidden'; }, bar);
    const png = (await page.screenshot({ clip: { x: row.x, y: row.y + 2, width: row.width, height: row.height - 4 } })).toString('base64');
    await page.evaluate((sel) => { document.querySelector(sel).style.visibility = ''; }, bar);
    return lab.evaluate(minContrast, [png, color]);
  };
  const bad = [];
  for (const [theme, scheme] of [['sky', 'dark'], ['sky', 'light'], ['redmoon', 'dark'], ['matchday', 'light']]) {
    await page.evaluate(([t, s]) => localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: t, scheme: s, v: 3 })), [theme, scheme]);
    await page.reload();
    await page.waitForSelector('[data-test=start-panel]');
    for (const [i, first] of ['.start-panel .pic-text', '.training-top .pic-text', '.plan-top .pic-text', '.data-top .pic-text'].entries()) {
      await page.locator('[data-test=main-tabs] [role=tab]').nth(i).tap();
      await page.waitForSelector(first);
      const at = await page.evaluate(() => window.scrollY);
      if (at) bad.push(`${theme} ${scheme} tab ${i}: opens scrolled by ${at}px`);
      const gap = (await page.locator(first).first().boundingBox()).y - (header.y + header.height);
      // Mit Bild: die Überschrift steht unter dem Motiv
      if (theme !== 'matchday' ? gap < 100 : Math.abs(gap - 24) > 1) bad.push(`${theme} ${scheme} tab ${i}: first text ${gap}px below the header`);
      // Text auf dem auslaufenden Bild, bei «Тренировка» mit jedem der sechs Bilder
      const names = i === 0 ? ['home'] : i === 1 && theme !== 'matchday' ? ['press', 'pull', 'legs', 'core', 'field', 'general'] : i === 2 ? ['plan'] : ['data'];
      for (const name of names) {
        await page.evaluate((n) => { const el = document.querySelector('.page-pic'); if (el) el.dataset.picture = n; }, name);
        await page.waitForTimeout(100);
        for (const text of [`${first} > .today-title`, `${first} > .today-text`, `${first} > .dt-label`, `${first} > .dt-note`]) {
          if (!await page.locator(text).count()) continue; // «План» ohne Programm hat keine zweite Zeile
          const c = await worst(text, text);
          if (c < 4.5) bad.push(`${theme} ${scheme} ${name} ${text}: ${c.toFixed(2)}`);
        }
      }
      // Auch kurze Seiten (neues Konto) sollen sich scrollen lassen
      await page.evaluate(() => { document.querySelector('.page').style.minHeight = '1800px'; });
      for (const y of [30, 90, 150, 210]) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await page.waitForTimeout(60);
        assert.deepEqual([await box('.app-header'), await box('.tabbar-wrap')], [header, nav], 'the bars do not scroll');
        for (const [bar, text] of [['.tabbar', '.tab-btn:not(.tab-active)'], ['.tabbar', '.tab-active'], ['.app-header-row', '.app-title']]) {
          const c = await worst(bar, text);
          if (c < 4.5) bad.push(`${theme} ${scheme} tab ${i} +${y}px ${text}: ${c.toFixed(2)}`);
        }
      }
      await page.evaluate(() => { document.querySelector('.page').style.minHeight = ''; window.scrollTo(0, 0); });
    }
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(errors, []);
  await labContext.close();
  await context.close();
});

test('Progress: trend list with search, picking an exercise, bodyweight reps, ranges', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `prog_${Date.now()}`);
  const now = Date.now();
  const at = (daysAgo) => new Date(now - daysAgo * 86_400_000).toISOString();
  const post = (daysAgo, sets) => api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: at(daysAgo), workoutType: 'Gym', durationSeconds: 3600, sessionRpe: 7, sets });
  const bench = (w) => ({ exerciseId: 1, exerciseName: 'Bench Press', weight: w, reps: 5, clientId: crypto.randomUUID() });
  const pull = (r) => ({ exerciseId: 17, exerciseName: 'Pull-ups', weight: 0, reps: r, clientId: crypto.randomUUID() });
  await post(200, [bench(80), pull(6)]);
  await post(20, [bench(90), pull(8)]);
  await post(10, [bench(95), pull(10)]);
  await post(2, [bench(92.5), pull(12)]);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=3');
  await openData(page, 'progress');
  await page.waitForSelector('[data-test=progress-hero] canvas');

  // Standard: meistgeloggte Übung; Bench: aktueller Wert, Bestwert separat
  const list = page.locator('[data-test=progress-list]');
  assert.equal(await list.locator('[data-exercise]').count(), 2);
  await list.locator('[data-exercise="id:1"]').click();
  await page.waitForFunction(() => document.querySelector('[data-test=progress-name]')?.textContent.includes('Bench'));
  assert.match(await page.innerText('[data-test=progress-latest]'), /^92\.5\s*kg$/);
  assert.match(await page.innerText('[data-test=progress-hero]'), /Best 95 kg/);
  assert.equal(await page.locator('[data-test=progress-recent] li').count(), 4);
  // Zeitraum 1M lässt den alten Wert weg
  await page.click('[data-range="1m"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-test=progress-recent] li').length === 3);

  // Klimmzüge ohne Zusatzgewicht: Wiederholungen statt leerem Gewichtsdiagramm
  await page.fill('[data-test=progress-search]', 'pull');
  assert.equal(await list.locator('[data-exercise]').count(), 1);
  await list.locator('[data-exercise="id:17"]').click();
  await page.waitForFunction(() => document.querySelector('[data-test=progress-name]')?.textContent.includes('Pull'));
  assert.match(await page.innerText('[data-test=progress-latest]'), /^12\s*reps$/);
  assert.equal(await page.locator('[data-test=progress-hero] canvas').count(), 1);
  await page.fill('[data-test=progress-search]', 'zzz');
  await page.waitForSelector('text=No exercise matches.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Training feedback: gym per workout, assisted machine, side plank per side, bike metrics, skip with reason', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `fb_${Date.now()}`);
  // Vorlage aus dem "anderen" Studio: Gravitron 25 kg Hilfe x8, Seitstütz, Fahrrad, Latzug
  await api('POST', '/api/workouts', token, {
    clientId: crypto.randomUUID(), date: new Date(Date.now() - 3 * 86_400_000).toISOString(), workoutType: 'Gym', gym: 'Orange Gym',
    sets: [
      { exerciseId: 111, weight: 25, reps: 8 },
      { exerciseId: 48, time: 30 },
      { exerciseId: 84, time: 900, distance: 6000 },
      { exerciseId: 44, weight: 50, reps: 10 },
    ],
  });
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=3');
  await openData(page, 'history');
  await page.waitForSelector('[data-test=history-gym] >> text=Orange Gym');
  await page.click('button:has-text("Perform again")');
  await page.waitForSelector('[data-test=workout]');

  // Studio: neues Studio anlegen -> gilt für diese Einheit
  await page.click('[data-test=gym-chip]');
  await page.waitForSelector('[data-test=gym-sheet]');
  assert.equal(await page.locator('[data-test=gym-sheet] [data-gym="Orange Gym"]').count(), 1); // aus der Historie
  await page.fill('[data-test=gym-input]', 'TopFit');
  await page.click('[data-test=gym-add]');
  await page.waitForSelector('[data-test=gym-sheet]', { state: 'detached' });
  assert.match(await page.innerText('[data-test=gym-chip]'), /TopFit/);

  // Gravitron: als "Hilfe" gekennzeichnet; 20 kg Hilfe im neuen Studio ist kein Rekord (dort gibt es noch keinen Vergleich)
  const gravitron = page.locator('[data-block="111"]');
  await gravitron.locator('[data-test=tag-assisted]').waitFor();
  assert.match(await gravitron.innerText(), /assist/i);
  await gravitron.locator('[data-test=ghost-weight]').fill('20');
  await gravitron.locator('[data-test=log-ghost]').click();
  await page.waitForTimeout(150);
  assert.equal(await gravitron.locator('[data-test=set-row].set-pr').count(), 0);
  // Zurück ins alte Studio: weniger Hilfe bei gleichen Wdh. = Rekord
  await page.click('[data-test=gym-chip]');
  await page.click('[data-test=gym-sheet] [data-gym="Orange Gym"]');
  await gravitron.locator('[data-test=ghost-weight]').fill('20');
  await gravitron.locator('[data-test=log-ghost]').click();
  await gravitron.locator('[data-test=set-row].set-pr').waitFor();

  // Seitstütz: Timer läuft pro Seite, Seitenwechsel dazwischen, geloggt wird die Zeit pro Seite
  const plank = page.locator('[data-block="48"]');
  assert.equal(await plank.locator('[data-test=tag-per-side]').count(), 1);
  await plank.locator('[data-test=start-hold]').click();
  await page.waitForSelector('[data-test=hold-side] >> text=Side 1 of 2');
  await page.waitForTimeout(4300);
  await page.click('[data-test=hold-done]');
  await page.waitForSelector('[data-test=hold-phase] >> text=Switch sides');
  await page.waitForSelector('[data-test=hold-side] >> text=Side 2 of 2');
  await page.waitForTimeout(5600);
  await page.click('[data-test=hold-done]');
  await page.waitForSelector('[data-test=hold-timer]', { state: 'detached' });
  assert.equal(await plank.locator('[data-test=set-row]').count(), 1);

  // Fahrrad: Zeit als mm:ss / Minuten, Distanz in km; Watt und Puls im Detail
  const bike = page.locator('[data-block="84"]');
  assert.match(await bike.innerText(), /time/i);
  await bike.locator('[data-test=ghost-time]').fill('25');
  await bike.locator('[data-test=ghost-km]').fill('10.5');
  await bike.locator('[data-test=ghost-km]').blur();
  await bike.locator('[data-test=log-ghost]').click();
  await bike.locator('[data-test=set-row] >> text=25:00').waitFor();
  await bike.locator('[data-test=set-row]').click();
  await page.fill('[data-test=cardio-power]', '180');
  await page.fill('[data-test=cardio-heartRate]', '150');
  await page.fill('[data-test=cardio-level]', '8');
  await page.click("button.cyber-btn:has-text(\"Update\")");

  // Latzug ausgelassen: Gerät besetzt
  const lat = page.locator('[data-block="44"]');
  await lat.locator("[aria-label=\"Exercise options\"]").click();
  await page.click('[data-test=sheet-note]');
  await page.waitForSelector('[data-test=note-sheet]');
  await page.fill('[data-test=exnote-text]', 'machine busy');
  await page.check('[data-test=exnote-skip]');
  await page.click('[data-reason=equipment]');
  await page.click('[data-test=exnote-save]');
  await lat.locator('[data-test=block-skipped] >> text=Machine busy or missing').waitFor();
  await page.waitForSelector('[data-test=note-sheet]', { state: 'detached' }); // Schließen-Animation abwarten

  // Speichern -> Server hat Studio, Notiz und Ausdauerwerte
  await page.click('[data-test=finish-workout]');
  await page.locator('form[role=dialog] button[type=submit]').click();
  await page.waitForSelector('[data-test=workout-summary]');
  await page.click('[data-test=summary-done]');
  await page.waitForFunction(async () => true);
  let saved;
  for (let i = 0; i < 20 && !saved; i++) {
    const list = await api('GET', '/api/workouts/history', token);
    saved = list.find((w) => w.gym === 'Orange Gym' && w.exerciseNotes?.length);
    if (!saved) await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(saved, 'workout with notes synced');
  assert.deepEqual(saved.exerciseNotes, [{ exerciseId: 44, note: 'machine busy', skipped: true, reason: 'equipment', pain: null }]);
  const bikeSet = saved.sets.find((s) => s.exerciseId === 84);
  assert.equal(bikeSet.time, 1500);
  assert.equal(bikeSet.distance, 10500);
  assert.equal(bikeSet.power, 180);
  assert.equal(bikeSet.heartRate, 150);
  assert.equal(bikeSet.level, 8);
  const plankSet = saved.sets.find((s) => s.exerciseId === 48);
  assert.ok(plankSet.time >= 1 && plankSet.time <= 3, `per side ${plankSet.time}`);
  assert.equal(saved.sets.filter((s) => s.exerciseId === 111).length, 2);

  // Verlauf zeigt Studio und ausgelassene Übung
  await page.waitForSelector('[data-test=history-skipped] >> text=machine busy');
  assert.deepEqual(errors, []);
  await context.close();
});

test('AI during the workout: sees the live session and changes it with one tap (with undo)', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `live_${Date.now()}`);
  await api('POST', '/api/workouts', token, {
    clientId: crypto.randomUUID(), date: new Date(Date.now() - 86_400_000).toISOString(), workoutType: 'Gym',
    sets: [{ exerciseId: 44, weight: 50, reps: 10 }, { exerciseId: 1, weight: 60, reps: 8 }],
  });
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=3');
  await openData(page, 'history');
  await page.click('button:has-text("Perform again")');
  await page.waitForSelector('[data-test=workout]');

  let sentSession = null;
  page.on('request', (req) => { if (req.url().endsWith('/api/ai/ask')) sentSession = JSON.parse(req.postData() ?? '{}').session ?? null; });
  await page.click('[data-test=workout-ai]');
  await page.waitForSelector('[data-test=ai-live]');
  await page.click('[data-live-suggestion=busy]');
  await page.waitForSelector('[data-role=assistant] >> text=Live workout: 2 exercises');
  const live = JSON.parse(sentSession);
  assert.deepEqual(live.exercises.map((e) => e.id), [44, 1]);

  // Karte: Latzug -> Kabelrudern, Planke dazu
  const card = page.locator('[data-action=workout]');
  await card.waitFor();
  assert.equal(await card.locator('[data-op]').count(), 2);
  await card.locator('[data-test=ai-action-apply]').click();
  await page.waitForSelector('[data-test=ai-action-apply] >> text=Saved');
  await page.click('[aria-label=Close] >> nth=-1');
  await page.waitForSelector('[data-test=ai-chat]', { state: 'detached' });
  await page.waitForSelector('[data-block="14"]');
  await page.waitForSelector('[data-block="47"] [data-test=block-hint] >> text=Core finisher');
  await page.waitForSelector('[data-block="44"]', { state: 'detached' }); // ohne Sätze: ersetzt, nicht zusätzlich
  assert.equal(await page.locator('[data-block="14"] [data-test=ghost-weight]').inputValue(), '40');

  // Rückgängig stellt den alten Stand her
  await page.click('[data-test=toast-action]');
  await page.waitForSelector('[data-block="44"]');
  await page.waitForSelector('[data-block="14"]', { state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('routines: create in the plan tab, tick off on the start screen, coach proposes one, edits sync to the server', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `routine_${Date.now()}`);

  // Anlegen im Plan-Tab: Name, Art, Tage, Dauer, Schritte (einer mit Katalog-Übung)
  await openPlan(page, 'routines');
  await page.click('[data-test=routine-new]');
  await page.waitForSelector('[data-test=routine-sheet]');
  await page.fill('[data-test=routine-title]', 'Ankle prevention');
  await page.click('[data-test=routine-sheet] [data-kind=prevention]');
  await page.click('[data-test=routine-sheet] [data-weeks="3"]');
  await page.fill('[data-test=routine-step-name] >> nth=0', 'Single-leg balance');
  await page.fill('[data-test=routine-step-dose] >> nth=0', '3 x 30 s per side');
  await page.click('[data-test=routine-add-step]');
  await page.fill('[data-test=routine-step-name] >> nth=1', 'Plank');
  await page.click('[data-test=routine-step-link] >> nth=1');
  await page.fill('[data-test=routine-link-search]', 'plank');
  await page.click('[data-link-pick="47"]');
  await page.click('[data-test=routine-save]');
  await page.waitForSelector('[data-test=routine-sheet]', { state: 'detached' });
  await page.waitForSelector('[data-test=routines-panel] >> text=Ankle prevention');

  let [routine] = await waitFor(async () => { const list = await api('GET', '/api/routines', token); return list.length === 1 && !list[0].pending ? list : null; });
  assert.equal(routine.kind, 'prevention');
  assert.equal(routine.days, 127);
  assert.deepEqual(routine.steps.map((s) => s.exerciseId ?? null), [null, 47]);
  assert.equal(Math.round((new Date(routine.endDate) - new Date(routine.startDate)) / 86400_000), 20);

  // Start-Bildschirm: heute fällig -> abhaken (geht zum Server), Schritte aufklappen, Animation öffnen
  await page.click('nav >> text=HOME');
  await page.waitForSelector('[data-test=routines-today] >> text=0 of 1 done');
  await page.click('[data-test=routine-check]');
  await page.waitForSelector('[data-test=routines-today] >> text=All done for today');
  routine = (await waitFor(async () => { const [r] = await api('GET', '/api/routines', token); return r.doneDates.length === 1 ? [r] : null; }))[0];
  await page.click('[data-test=routines-today] >> text=Ankle prevention');
  await page.click('[data-test=routine-step-info]');
  await page.waitForSelector('[data-test=exercise-info] >> text=Plank');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=exercise-info]', { state: 'detached' });

  // Coach schlägt eine Routine vor - gespeichert erst nach Tipp
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  await page.fill('[data-test=ai-input]', 'Give me a stretching routine until the end of the month');
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-action=routine] >> text=Stretching after training');
  assert.equal((await api('GET', '/api/routines', token)).length, 1, 'nothing saved before confirming');
  await page.click('[data-action=routine] [data-test=ai-action-apply]');
  await page.waitForSelector('[data-action=routine] >> text=Saved');
  const both = await waitFor(async () => { const list = await api('GET', '/api/routines', token); return list.length === 2 ? list : null; });
  const coach = both.find((r) => r.title === 'Stretching after training');
  assert.equal(coach.source, 'coach');
  assert.equal(coach.days, 1 | 4 | 16);
  await page.click('[aria-label=Close] >> nth=-1');

  // Bearbeiten und vorzeitig beenden: verschwindet aus "heute", bleibt unter "Beendet"
  await openPlan(page, 'routines');
  await page.click('[data-test=routines-panel] >> text=Ankle prevention');
  // Detailansicht: Verlauf zeigt heute als erledigt, dann bearbeiten
  await page.waitForSelector('[data-test=routine-detail] [data-state="done"]');
  await page.click('[data-test=routine-edit]');
  await page.click('[data-test=routine-finish]');
  await page.waitForSelector('[data-test=routines-panel] summary >> text=Finished · 1');
  await waitFor(async () => { const list = await api('GET', '/api/routines', token); const r = list.find((x) => x.title === 'Ankle prevention'); return r.endDate < r.startDate || r.endDate === r.startDate ? list : null; });

  assert.deepEqual(errors, []);
});

test('AI plan written in another language can be translated from the plan tab', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `translate_${Date.now()}`);
  await api('POST', '/api/programs', token, { name: 'Сила и скорость', goal: 'Strength', weeks: 6, days: [{ name: 'Ноги', notes: 'Не накануне матча.', exercises: [{ exerciseId: 1, sets: 3, repsMin: 5, repsMax: 5, note: '~80% 1RM' }] }] });
  await page.reload();
  await openPlan(page, 'program');
  await page.click('[data-test=plan-translate]');
  await page.waitForSelector('[data-test=plan-translate]', { state: 'detached' });
  const [program] = await api('GET', '/api/programs', token);
  assert.equal(program.translations['Ноги'].de, 'Ноги (DE)');
  assert.deepEqual(errors, []);
});

test('routines several times a day: tick rounds, catch up a missed day and fix history', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `rounds_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await api('PUT', '/api/routines/rt-e2erounds', token, {
    title: 'Stretch 3x', kind: 'mobility', days: 127, timesPerDay: 3, times: ['00:00', '00:01', '00:02'], startDate: day(-3), endDate: day(10), reason: null,
    steps: [{ name: 'Hip flexor', dose: '2 x 45 s' }], doneDates: [day(-3), day(-3), day(-3)], source: 'user',
  });
  await page.reload();
  await page.waitForSelector('[data-test=routines-today] >> text=0 of 1 done');

  // Großer Haken zählt Durchgänge: 1/3, 2/3, 3/3 -> erledigt
  const row = page.locator('[data-routine=rt-e2erounds]');
  await row.locator('[data-test=routine-check]').click();
  await row.locator('[data-test=routine-check] >> text=1/3').waitFor();
  await row.locator('[data-test=routine-check]').click();
  await row.locator('button:has-text("Stretch 3x")').click();
  // Einzelner Durchgang: Punkt 3 setzt 3/3
  await row.locator('[data-pip="3"]').click();
  await page.waitForSelector('[data-test=routines-today] >> text=All done for today');

  // Gestern nicht abgehakt -> nachtragen (alle Durchgänge)
  await row.locator('[data-test=routine-catch-up]').click();
  let r = await waitFor(async () => { const [x] = await api('GET', '/api/routines', token); return x.doneDates.length === 9 ? x : null; });
  assert.equal(r.doneDates.filter((d) => d === day(0)).length, 3);
  assert.equal(r.doneDates.filter((d) => d === day(-1)).length, 3);

  // Verlauf: vorgestern fehlt -> antippen zählt einen Durchgang
  await row.locator('[data-test=routine-history]').click();
  await page.waitForSelector(`[data-test=routine-detail] [data-cell="${day(-2)}"][data-state="missed"]`);
  await page.click(`[data-test=routine-detail] [data-cell="${day(-2)}"]`);
  await page.waitForSelector(`[data-test=routine-detail] [data-cell="${day(-2)}"][data-state="partial"]`);
  r = await waitFor(async () => { const [x] = await api('GET', '/api/routines', token); return x.doneDates.length === 10 ? x : null; });
  assert.deepEqual(errors, []);
});

test('routine ticks from a stale second device neither erase nor bring back ticks; returning to the app sends what is pending', async () => {
  const { page, context, errors } = await newPage();
  const token = await register(page, `twodev_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const put = (body) => api('PUT', '/api/routines/rt-e2etwodev', token, {
    title: 'Two devices', kind: 'mobility', days: 127, timesPerDay: 1, times: [], startDate: day(-3), endDate: day(10), reason: null,
    steps: [{ name: 'Hip flexor', dose: '2 x 45 s' }], source: 'user', ...body,
  });
  const done = async () => (await api('GET', '/api/routines', token))[0].doneDates;
  await put({ doneDates: [day(-2)] });
  await page.reload();
  await page.waitForSelector('[data-test=routines-today] >> text=0 of 1 done');

  // Anderes Gerät: vorgestern gelöst, gestern abgehakt - diese Seite weiß davon nichts
  await put({ doneDates: [day(-1)], doneChanges: [{ day: day(-2), from: 1, to: 0 }, { day: day(-1), from: 0, to: 1 }] });
  await put({ title: 'Renamed elsewhere', doneDates: [day(-1)], doneChanges: [], pain: [{ day: day(-1), level: 4 }] });
  await context.setOffline(true);
  await page.click('[data-routine=rt-e2etwodev] [data-test=routine-check]');
  await page.waitForSelector('[data-test=routines-today] >> text=All done for today');
  assert.deepEqual(await done(), [day(-1)]);

  // Zurück in der App: ohne neues Antippen gesendet, nichts gelöscht, nichts zurückgeholt
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await waitFor(async () => ((await done()).length === 2 ? true : null));
  assert.deepEqual(await done(), [day(-1), day(0)]);
  assert.deepEqual((await api('GET', '/api/routines', token))[0].pain, [{ day: day(-1), level: 4 }], 'pain from the other device stays');
  assert.equal((await api('GET', '/api/routines', token))[0].title, 'Renamed elsewhere', 'ticking does not bring the old name back');
  assert.deepEqual(errors, []);
});

test('signing out offline keeps unsent changes for this account only and sends them after the next sign-in', async () => {
  const { page, context, errors } = await newPage();
  const name = `leaver_${Date.now()}`;
  const token = await register(page, name);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await api('PUT', '/api/routines/rt-e2eleaver', token, {
    title: 'Leaver', kind: 'mobility', days: 127, timesPerDay: 1, times: [], startDate: today, endDate: null, reason: null,
    steps: [{ name: 'Hip flexor', dose: null }], source: 'user', doneDates: [],
  });
  await page.reload();
  await page.waitForSelector('[data-routine=rt-e2eleaver]');
  await context.setOffline(true);
  await page.click('[data-routine=rt-e2eleaver] [data-test=routine-check]');
  await page.waitForSelector('[data-test=routines-today] >> text=All done for today');

  // Warnung nennt die offene Änderung, obwohl keine Einheit wartet
  await openSettings(page, 'account');
  await page.click('[data-test=logout]');
  await page.waitForSelector('[role=alertdialog] >> text=1 change is not synced yet.');
  await page.click('[role=alertdialog] button:text-is("Log out")');
  await page.waitForSelector('#auth-user');
  await context.setOffline(false);

  // Jemand anderes meldet sich auf demselben Gerät an: sieht und sendet nichts davon
  const other = await register(page, `guest_${Date.now()}`);
  assert.equal(await page.locator('[data-routine=rt-e2eleaver]').count(), 0);
  assert.deepEqual(await api('GET', '/api/routines', other), []);
  await logoutViaSettings(page);

  await page.fill('#auth-user', name);
  await page.fill('#auth-pass', PASSWORD);
  await page.click('button[type=submit]');
  await waitFor(async () => (await api('GET', '/api/routines', token))[0].doneDates.length === 1);
  await page.waitForSelector('[data-test=routines-today] >> text=All done for today');
  assert.deepEqual(errors, []);
});

test('another account in a second tab: the first tab follows and never sends its data to the new account', async () => {
  const { page, context, errors } = await newPage();
  const token = await register(page, `taba_${Date.now()}`);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await api('PUT', '/api/routines/rt-e2etabs', token, {
    title: 'First tab', kind: 'mobility', days: 127, timesPerDay: 1, times: [], startDate: today, endDate: null, reason: null,
    steps: [{ name: 'Hip flexor', dose: null }], source: 'user', doneDates: [],
  });
  await page.reload();
  await page.waitForSelector('[data-routine=rt-e2etabs]');

  const second = await context.newPage();
  await second.goto(BASE);
  await second.waitForSelector('[data-routine=rt-e2etabs]');
  await logoutViaSettings(second);
  const other = await register(second, `tabb_${Date.now()}`);

  // Der erste Tab lädt von selbst neu und zeigt das neue Konto
  await page.waitForSelector('[data-routine=rt-e2etabs]', { state: 'detached' });
  await page.waitForSelector('[data-test=start-empty]');
  assert.deepEqual(await api('GET', '/api/routines', other), []);
  assert.equal((await api('GET', '/api/routines', token)).length, 1);
  assert.deepEqual(errors, []);
});

test('extra sessions: never on a match day, double day allowed, start from the start screen, done after saving; coach card moves the plan first', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `planned_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const bit = (iso) => 1 << ((new Date(`${iso}T12:00:00`).getDay() + 6) % 7);
  const plan = await api('POST', '/api/programs', token, { name: 'Plan', goal: 'Strength', weeks: 6, days: [{ name: 'A', exercises: [{ exerciseId: 1, sets: 3, repsMin: 5, repsMax: 5 }] }] });
  await api('PUT', `/api/programs/${plan.id}/schedule`, token, { trainingDays: bit(day(1)), matchDays: bit(day(3)) });
  await page.reload();

  // Plan-Tab: neue Einheit - Spieltag gesperrt, Trainingstag morgen = Doppeltag (nur Hinweis), freie Tage als Chips
  await openPlan(page, 'planned');
  await page.click('[data-test=planned-new]');
  await page.waitForSelector('[data-test=planned-sheet]');
  await page.fill('[data-test=planned-date]', day(3));
  await page.waitForSelector('[data-test=planned-conflict]');
  await page.fill('[data-test=planned-date]', day(1));
  await page.waitForSelector('[data-test=planned-double]');
  assert.equal(await page.locator('[data-test=planned-conflict]').count(), 0);
  assert.equal(await page.locator(`[data-free="${day(1)}"]`).count(), 0);
  await page.click(`[data-free="${day(0)}"]`);
  assert.equal(await page.locator('[data-test=planned-conflict]').count(), 0);
  await page.fill('[data-test=planned-title]', 'Speed extra');
  await page.click('[data-test=planned-sheet] [data-category=Football]');
  await page.click('[data-test=planned-add-exercise]');
  await page.fill('[data-test=planned-search]', 'bench press');
  await page.click('[data-test=planned-sheet] [data-pick="1"]');
  await page.click('[data-test=planned-save]');
  await page.waitForSelector('[data-test=planned-sheet]', { state: 'detached' });
  await page.waitForSelector('[data-test=planned-panel] >> text=Speed extra');
  let [pl] = await waitFor(async () => { const list = await api('GET', '/api/planned', token); return list.length === 1 && list[0].date === day(0) ? list : null; });
  assert.equal(pl.status, 'planned');

  // Server lehnt einen Spieltag ab
  const res = await fetch(`${BASE}/api/planned/pl-e2econflict`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ date: day(3), title: 'X', category: 'Gym', exercises: [{ exerciseId: 1, sets: 3 }] }) });
  assert.equal(res.status, 409);

  // Start-Bildschirm: heute geplant -> starten, Satz loggen, speichern -> Termin erledigt
  await page.click('nav >> text=HOME');
  await page.click('[data-test=planned-today] [data-test=planned-start]');
  await page.waitForSelector('[data-test=finish-workout]');
  const block = page.locator('[data-block="1"]');
  await block.locator('[data-test=ghost-weight]').fill('60');
  await block.locator('[data-test=ghost-reps]').fill('5');
  await block.locator('[data-test=log-ghost]').click();
  await page.click('button[aria-label="Stop timer"]');
  await page.click('[data-test=finish-workout]');
  await saveWorkout(page);
  pl = (await waitFor(async () => { const list = await api('GET', '/api/planned', token); return list[0]?.status === 'done' ? list : null; }))[0];
  assert.ok(pl.workoutClientId, 'linked to the logged workout');
  await page.waitForSelector('[data-test=planned-today]', { state: 'detached' });

  // Kalender: Raute am Tag, Tagesansicht mit Status
  await page.click('[role=tab] >> nth=3');
  await openData(page, 'calendar');
  await page.click(`[data-test=calendar-grid] [data-day="${day(0)}"]`);
  await page.waitForSelector('[data-test=calendar-session] >> text=Speed extra');
  // Plan-Tag morgen: Zusatz-Einheit als Doppeltag möglich; Spieltag: nicht
  await page.click(`[data-test=calendar-grid] [data-day="${day(1)}"]`);
  await page.waitForSelector('[data-test=calendar-plan-day]');
  assert.equal(await page.locator('[data-test=calendar-add-session]').count(), 1);
  if (day(3).slice(0, 7) === day(0).slice(0, 7)) {
    await page.click(`[data-test=calendar-grid] [data-day="${day(3)}"]`);
    await page.waitForSelector('[data-test=calendar-plan-day] >> text=Match');
    assert.equal(await page.locator('[data-test=calendar-add-session]').count(), 0);
  }

  // Coach: Einheit planen -> Karte, Übernehmen legt sie an einem freien Tag an
  await page.click('nav >> text=HOME');
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  await page.fill('[data-test=ai-input]', 'Plan me an extra session this week');
  // Der Coach verschiebt dabei auch den Wochenplan (Karte in derselben Antwort) - die Einheit wendet ihn zuerst an
  await page.click('[data-test=ai-send]');
  await page.waitForSelector('[data-action=session] >> text=Speed & agility');
  await page.click('[data-action=session] [data-test=ai-action-apply]');
  await page.waitForSelector('[data-action=session] >> text=In your calendar');
  const all = await waitFor(async () => { const list = await api('GET', '/api/planned', token); return list.length === 2 ? list : null; });
  const coach = all.find((x) => x.source === 'coach');
  const [program] = await api('GET', '/api/programs', token);
  assert.equal(program.trainingDays, 1 | 4 | 16, 'schedule card was applied first');
  assert.equal(program.trainingDays & bit(coach.date), 0, 'not on a plan day');
  assert.equal(program.matchDays & bit(coach.date), 0, 'not on a match day');
  assert.deepEqual(errors, []);
});

test('long coach texts stay readable on a narrow phone (no squeezed step names, no sideways scroll)', async () => {
  const { page, errors } = await newPage();
  await page.setViewportSize({ width: 320, height: 720 });
  const token = await register(page, `narrow_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await api('PUT', '/api/routines/rt-e2enarrow', token, {
    title: 'Растяжка бедра 3 раза в день после травмы задней поверхности', kind: 'rehab', days: 127, timesPerDay: 3, startDate: day(-2), endDate: day(8), source: 'coach',
    steps: [{ name: 'Утро: растяжка задней поверхности бедра стоя у стены, носок на себя', dose: '3 × 30 с на ногу, боль до 3/10' }], doneDates: [],
  });
  await api('PUT', '/api/planned/pl-e2enarrow', token, { date: day(0), title: 'Дополнительная скоростная тренировка', category: 'Football', exercises: [{ exerciseId: 12, sets: 6, distance: 30 }] });
  await page.reload();
  await page.locator('[data-routine=rt-e2enarrow] button:has-text("Растяжка")').click();
  const name = page.locator('[data-routine=rt-e2enarrow] .routine-step-name');
  const box = await name.boundingBox();
  assert.ok(box.width > 150, `step name has room (${box.width}px)`);
  assert.ok(box.height < 120, `step name wraps normally (${box.height}px)`);
  await page.waitForSelector('[data-test=planned-today] [data-test=planned-skip]');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  assert.deepEqual(errors, []);
});

test('rehab pain, round times, routine library and reminders: logged, synced and planned', async () => {
  const { page, errors } = await newPage();
  await page.context().grantPermissions(['notifications']);
  const token = await register(page, `pain_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await api('PUT', '/api/routines/rt-e2epain1', token, {
    title: 'Calf rehab', kind: 'rehab', days: 127, timesPerDay: 2, times: ['00:00', '00:01'], startDate: day(-3), endDate: day(10),
    steps: [{ name: 'Calf raise', dose: '3 x 15' }], pain: [{ day: day(-2), level: 5 }, { day: day(-1), level: 4 }],
  });
  await page.reload();

  // Durchgänge des Tages mit Uhrzeit stehen in der Zeile
  await page.waitForSelector('[data-routine=rt-e2epain1] [data-round="2"] >> text=00:01');
  // Erster Haken des Tages -> Schmerz-Frage; 3 wählen -> Abzeichen, Server hat den Wert
  await page.click('[data-routine=rt-e2epain1] [data-test=routine-check]');
  await page.click('[data-test=pain-ask] [data-pain="3"]');
  await page.waitForSelector('[data-routine=rt-e2epain1] [data-test=pain-badge]');
  const saved = await waitFor(async () => {
    const list = await api('GET', '/api/routines', token);
    const r = list.find((x) => x.clientId === 'rt-e2epain1');
    return r?.pain?.some((p) => p.day === day(0) && p.level === 3) ? r : null;
  });
  assert.deepEqual(saved.times, ['00:00', '00:01']);
  assert.equal(saved.doneDates.filter((d) => d === day(0)).length, 1);
  // Zweiter Haken fragt nicht noch einmal
  await page.click('[data-routine=rt-e2epain1] [data-test=routine-check]');
  await page.waitForTimeout(500); // Zuklapp-Animation der Frage
  assert.equal(await page.locator('[data-test=pain-ask]').count(), 0);

  // Detail: Verlauf mit Tendenz
  await page.click('[data-routine=rt-e2epain1] button >> nth=1');
  await page.click('[data-routine=rt-e2epain1] [data-test=routine-history]');
  await page.waitForSelector('[data-test=routine-pain] svg circle');
  assert.equal(await page.locator('[data-test=routine-pain] svg circle').count(), 3);
  await page.keyboard.press('Escape');

  // Bibliothek: Nordic übernehmen -> Editor mit Vorlage, 3x täglich mit vorgeschlagenen Zeiten speichern
  await page.click('[role=tab] >> nth=2');
  await page.click('[data-plan-row=routines]');
  await page.click('[data-test=routine-library-open]');
  await page.click('[data-template=nordic] button >> nth=0');
  await page.click('[data-template=nordic] [data-test=library-use]');
  await page.waitForSelector('[data-test=routine-sheet]');
  assert.equal(await page.inputValue('[data-test=routine-title]'), 'Nordic hamstring program');
  await page.click('[data-test=routine-times-more]');
  await page.click('[data-test=routine-times-suggest]');
  await page.click('[data-test=routine-save]');
  const nordic = await waitFor(async () => (await api('GET', '/api/routines', token)).find((x) => x.title === 'Nordic hamstring program'));
  assert.equal(nordic.kind, 'prevention');
  assert.deepEqual(nordic.times, ['08:00', '20:00']);
  assert.equal(nordic.steps[1].exerciseId, 50);
  assert.equal(nordic.endDate, day(69));

  // Erinnerungen einschalten -> für die nächsten 7 Tage geplant
  await openSettings(page, 'reminders');
  await page.click('[data-test=reminders-enable]');
  await page.waitForFunction(() => /\b([1-9]\d*) reminders? planned/.test(document.querySelector('[data-test=reminders-count]')?.textContent ?? ''));
  // Täglicher Check-in mit eigener Uhrzeit
  await page.waitForSelector('text=Wellness check-in');
  assert.deepEqual(errors, []);
});

test('start screen: week strip and the weekly report send the numbers to the coach', async () => {
  const { page, errors } = await newPage();
  // Sonntag 12:00 (Bericht der laufenden Woche)
  await page.clock.setFixedTime(new Date(2026, 10, 15, 12, 0));
  const token = await register(page, `week_${Date.now()}`);
  await api('POST', '/api/workouts', token, { clientId: 'wk-e2e-1', date: new Date(2026, 10, 12, 18).toISOString(), workoutType: 'Gym', durationSeconds: 3600, sessionRpe: 7,
    sets: [{ exerciseId: 1, weight: 60, reps: 8, clientId: crypto.randomUUID() }] });
  await page.reload();
  await page.waitForSelector('[data-test=week-strip]');
  assert.equal(await page.locator('[data-test=week-strip] .week-day').count(), 7);
  await page.click('[data-test=week-strip] [data-day="2026-11-12"]');
  await page.waitForFunction(() => /1 session logged/.test(document.querySelector('[data-test=week-detail]')?.textContent ?? ''));
  await page.waitForSelector('[data-test=week-report]');
  assert.equal((await page.textContent('[data-test=report-sessions]')).trim().split(/\s/)[0], '1');
  // Mit dem Coach auswerten: die Zahlen der Woche gehen mit der Frage raus
  const ask = page.waitForRequest((r) => r.url().endsWith('/api/ai/ask') && r.method() === 'POST');
  await page.click('[data-test=week-report-ask]');
  const question = JSON.parse((await ask).postData()).question;
  assert.match(question, /Weekly review/);
  assert.match(question, /Sessions: 1 \(previous week 0\)/);
  await page.waitForSelector('[data-test=ai-chat] [data-test=ai-text]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=ai-chat]', { state: 'detached' });
  // Ausblenden merkt sich die Woche
  await page.click('[data-test=week-report-hide]');
  assert.equal(await page.locator('[data-test=week-report]').count(), 0);
  await page.reload();
  await page.waitForSelector('[data-test=week-strip]');
  assert.equal(await page.locator('[data-test=week-report]').count(), 0);
  assert.deepEqual(errors, []);
});

test('routine player: timer phases, remaining rounds and a finished round ticked on the server', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `player_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await api('PUT', '/api/routines/rt-e2eplay1', token, {
    title: 'Hip mobility', kind: 'mobility', days: 127, timesPerDay: 3, times: ['00:00'], startDate: day(-1), endDate: day(10),
    steps: [{ name: 'Hip flexor stretch', dose: '2 x 30 s per side' }, { name: 'Glute bridge', dose: '2 x 10' }],
  });
  await page.reload();
  // Zeiten werden auf 3 Durchgänge aufgefüllt, die Zeile zeigt die Durchgänge des Tages
  await page.waitForSelector('[data-routine=rt-e2eplay1] [data-test=routine-rounds]');
  assert.equal(await page.locator('[data-routine=rt-e2eplay1] [data-round]').count(), 3);
  assert.match(await page.textContent('[data-routine=rt-e2eplay1] [data-round="1"]'), /Morning/);
  assert.match(await page.textContent('[data-routine=rt-e2eplay1] [data-test=routine-play]'), /Morning/);
  await page.click('[data-routine=rt-e2eplay1] [data-test=routine-play]');
  await page.waitForSelector('[data-test=routine-player]');
  assert.match(await page.textContent('[data-test=player-round]'), /Morning · 1\/3/);
  assert.match(await page.textContent('[data-test=player-kind]'), /Set 1 of 2 · left side/);
  assert.match(await page.textContent('[data-test=player-time]'), /^(30|29)$/);
  // Pause hält die Zeit an
  await page.click('[data-test=player-pause]');
  const paused = await page.textContent('[data-test=player-time]');
  await page.waitForTimeout(1300);
  assert.equal(await page.textContent('[data-test=player-time]'), paused);
  await page.click('[data-test=player-pause]');
  // Durch alle Phasen: Halten wird übersprungen, Wiederholungen mit "Done"
  for (let i = 0; i < 20 && !(await page.locator('[data-test=player-finished]').count()); i++) {
    await page.click((await page.locator('[data-test=player-done-step]').count()) ? '[data-test=player-done-step]' : '[data-test=player-skip]');
  }
  await page.waitForSelector('[data-test=player-finished]');
  assert.match(await page.textContent('[data-test=player-finished]'), /Ticked: 1 of 3 today/);
  assert.match(await page.textContent('[data-test=player-finish-title]'), /Morning done/);
  assert.match(await page.textContent('[data-test=player-next-round]'), /Next: /);
  await page.click('[data-test=player-done]');
  const saved = await waitFor(async () => {
    const r = (await api('GET', '/api/routines', token)).find((x) => x.clientId === 'rt-e2eplay1');
    return r?.doneDates.filter((d) => d === day(0)).length === 1 ? r : null;
  });
  // Abhaken ändert die gespeicherten Zeiten nicht; die fehlenden ergänzt jedes Gerät selbst für die Anzeige
  assert.deepEqual(saved.times, ['00:00']);
  assert.equal(await page.locator('[data-routine=rt-e2eplay1] [data-round]').count(), 3);
  assert.match(await page.getAttribute('[data-routine=rt-e2eplay1] [data-round="1"]', 'class'), /is-done/);
  // Alles erledigt: der große Haken löst nicht still einen Durchgang, sondern klappt die Durchgänge auf
  for (let i = 0; i < 2; i++) {
    await page.click('[data-routine=rt-e2eplay1] [data-test=routine-check]');
    // Durchgang noch nicht dran -> Rückfrage
    if (await page.locator('[data-routine=rt-e2eplay1] [data-test=routine-early-yes]').count()) await page.click('[data-routine=rt-e2eplay1] [data-test=routine-early-yes]');
  }
  await waitFor(async () => (await page.getAttribute('[data-routine=rt-e2eplay1] [data-test=routine-check]', 'aria-pressed')) === 'true');
  await page.click('[data-routine=rt-e2eplay1] button >> nth=1'); // aufklappen
  await page.click('[data-routine=rt-e2eplay1] button >> nth=1'); // zuklappen
  await page.click('[data-routine=rt-e2eplay1] [data-test=routine-check]');
  await page.waitForSelector('[data-routine=rt-e2eplay1] [data-test=routine-today-steps]');
  assert.equal(await page.getAttribute('[data-routine=rt-e2eplay1] [data-test=routine-check]', 'aria-pressed'), 'true');
  assert.deepEqual(errors, []);
});

test('routine closed before midnight continues after midnight and counts for yesterday', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `midnight_${Date.now()}`);
  const now = new Date();
  const at = (add, h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, h, m);
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await page.clock.install({ time: at(-1, 23, 50) });
  await api('PUT', '/api/routines/rt-e2enight', token, {
    title: 'Ankle rehab', kind: 'mobility', days: 127, timesPerDay: 2, startDate: ymd(at(-1, 12, 0)), endDate: null,
    steps: [{ name: 'Calf raise', dose: '1 x 12' }, { name: 'Balance', dose: '1 x 10' }],
  });
  await page.reload();
  const row = page.locator('[data-routine=rt-e2enight]');
  await row.locator('[data-test=routine-play]').click();
  await page.click('[data-test=player-done-step]');
  await page.click('[data-test=player-close]');
  // Nach Mitternacht, App neu gestartet
  await page.clock.setSystemTime(at(0, 0, 20));
  await page.reload();
  await row.locator('[data-test=routine-play]').waitFor();
  assert.match(await row.locator('[data-test=routine-play]').textContent(), /Continue/);
  await row.locator('[data-test=routine-play]').click();
  assert.match(await page.textContent('[data-test=player-resumed]'), /counts for yesterday/);
  for (let i = 0; i < 9 && !(await page.locator('[data-test=player-finished]').count()); i++) {
    await page.click((await page.locator('[data-test=player-done-step]').count()) ? '[data-test=player-done-step]' : '[data-test=player-skip]');
  }
  assert.match(await page.textContent('[data-test=player-finished]'), /Ticked: 1 of 2 yesterday/);
  const saved = await waitFor(async () => {
    const r = (await api('GET', '/api/routines', token)).find((x) => x.clientId === 'rt-e2enight');
    return r?.doneDates.length ? r : null;
  });
  assert.deepEqual(saved.doneDates, [ymd(at(-1, 12, 0))]);
  assert.deepEqual(errors, []);
});

test('routine rounds by time of day: later rounds ask first, closing the player keeps the progress', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `slots_${Date.now()}`);
  const now = new Date();
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // Fester Zeitpunkt 09:00: Morgen ist dran, Mittag (13:00) und Abend (20:00) noch nicht
  await page.clock.install({ time: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0) });
  await api('PUT', '/api/routines/rt-e2eslots', token, {
    title: 'Ankle rehab', kind: 'mobility', days: 127, timesPerDay: 3, times: ['08:00', '13:00', '20:00'], startDate: ymd, endDate: null,
    steps: [{ name: 'Calf raise', dose: '2 x 12' }, { name: 'Balance', dose: '30 s' }],
  });
  await page.reload();
  const row = page.locator('[data-routine=rt-e2eslots]');
  await row.locator('[data-test=routine-rounds]').waitFor();
  assert.match(await row.locator('[data-round="1"]').getAttribute('class'), /is-now/);
  assert.match(await row.locator('[data-round="2"]').getAttribute('class'), /is-later/);

  // Morgen im Player anfangen, nach dem ersten Schritt schließen -> Stand bleibt (auch nach Neuladen)
  assert.match(await row.locator('[data-test=routine-play]').textContent(), /Morning/);
  await row.locator('[data-test=routine-play]').click();
  await page.waitForSelector('[data-test=routine-player]');
  await page.click('[data-test=player-done-step]'); // 2 × 12: Satz 1
  await page.click('[data-test=player-close]');
  await page.reload();
  await row.locator('[data-test=routine-play]').waitFor();
  assert.match(await row.locator('[data-test=routine-play]').textContent(), /Continue/);
  await row.locator('[data-test=routine-play]').click();
  await page.waitForSelector('[data-test=player-resumed]');
  for (let i = 0; i < 12 && !(await page.locator('[data-test=player-finished]').count()); i++) {
    await page.click((await page.locator('[data-test=player-done-step]').count()) ? '[data-test=player-done-step]' : '[data-test=player-skip]');
  }
  assert.match(await page.textContent('[data-test=player-finish-title]'), /Morning done/);
  assert.match(await page.textContent('[data-test=player-next-round]'), /Midday at 13:00/);
  await page.click('[data-test=player-done]');

  // Mittag ist noch nicht dran: Haken fragt nach, "Later" ändert nichts
  await row.locator('[data-test=routine-check]').click();
  await row.locator('[data-test=routine-early]').waitFor();
  assert.match(await row.locator('[data-test=routine-early]').textContent(), /Midday is planned for 13:00 \(from 12:15\)/);
  await row.locator('button:has-text("Later")').click();
  assert.match(await row.locator('[data-test=routine-check]').textContent(), /1\/3/);
  // Mittags (12:30) ohne Rückfrage
  await page.clock.setSystemTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 30));
  await page.clock.runFor(61_000);
  await row.locator('[data-test=routine-check]').click();
  await row.locator('[data-test=routine-check] >> text=2/3').waitFor();
  assert.equal(await row.locator('[data-test=routine-early]').count(), 0);
  const saved = await waitFor(async () => {
    const r = (await api('GET', '/api/routines', token)).find((x) => x.clientId === 'rt-e2eslots');
    return r?.doneDates.filter((d) => d === ymd).length === 2 ? r : null;
  });
  assert.ok(saved);
  assert.deepEqual(errors, []);
});

test('athlete data: fitness tests with levels, protein, weight and match details reach the server', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `athlete_${Date.now()}`);
  await page.click('nav >> text=DATA');
  await openData(page, 'tests');
  await page.waitForSelector('[data-test=tests-card]');
  await page.click('[data-test=tests-new]');
  await page.fill('[data-test-input=sprint30] input', '4.2');
  await page.fill('[data-test-input=cmj] input', '41');
  await page.click('[data-test=test-save]');
  await page.waitForSelector('[data-test-id=cmj] .level-chip');
  assert.equal((await page.textContent('[data-test-id=cmj] .level-chip')).trim(), 'Pro');
  assert.equal((await page.textContent('[data-test-id=sprint30] .level-chip')).trim(), 'Semi-pro');
  const tests = await waitFor(async () => { const l = await api('GET', '/api/fitness-tests', token); return l.length === 2 ? l : null; });
  assert.deepEqual(tests.map((x) => `${x.test}:${x.value}`).sort(), ['cmj:41', 'sprint30:4.2']);

  await openData(page, 'body');
  await page.click('[data-test=protein] [data-protein="quark"]'); // Magerquark 250 g = 30 g
  await page.fill('[data-test=protein-custom]', '40');
  await page.click('[data-test=protein-add]');
  await page.fill('[data-test=weight-input]', '75.4');
  await page.click('[data-test=weight-save]');
  const daily = await waitFor(async () => { const l = await api('GET', '/api/daily', token); return l[0]?.weightKg === 75.4 ? l : null; });
  assert.equal(daily.length, 1);
  const protein = await waitFor(async () => { const l = await api('GET', '/api/protein', token); return l.length === 2 ? l : null; });
  assert.deepEqual(protein.map((p) => `${p.food}:${p.grams}`).sort(), ['null:40', 'quark:30']);

  // Spiel mit Position, Endstand und Selbsteinschätzung
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.click('[data-test=log-match]');
  await page.fill('#match-minutes', '75');
  await page.click('[data-match-rpe="7"]');
  await page.click('[data-test=match-position] [data-position=winger]');
  await page.fill('[data-test=match-team-goals]', '3');
  await page.fill('[data-test=match-opp-goals]', '1');
  await page.fill('[data-test=match-went-well]', 'Won my 1v1s');
  await page.fill('[data-test=match-to-improve]', 'Pressing');
  await page.click('form[role=dialog] button[type=submit]');
  const match = await waitFor(async () => (await api('GET', '/api/workouts/history', token)).find((w) => w.workoutType === 'Match'));
  assert.deepEqual({ ...match.match }, { goals: null, assists: null, opponent: null, position: 'winger', teamGoals: 3, opponentGoals: 1, wentWell: 'Won my 1v1s', toImprove: 'Pressing' });
  assert.deepEqual(errors, []);
});

test('team training: team days in the week plan, log from today, counted in load, filter and edit in history', async () => {
  const { page, errors, context } = await newPage();
  const token = await register(page, `team_${Date.now()}`);
  const program = await api('POST', '/api/programs/templates/football-strength', token);
  const wd = (new Date().getDay() + 6) % 7;
  const matchWd = (wd + 2) % 7;
  await api('PUT', `/api/programs/${program.id}/schedule`, token, { trainingDays: 1 << wd, matchDays: 1 << matchWd });
  await page.reload();

  // Wochenplan: heute zusätzlich Mannschaftstraining (Doppeltag), Spieltag ist gesperrt
  await openPlan(page, 'program');
  await page.click('[data-test=schedule-edit]');
  assert.equal(await page.isDisabled(`[data-test=schedule-team-row] [data-team-day="${matchWd}"]`), true);
  await page.click(`[data-test=schedule-team-row] [data-team-day="${wd}"]`);
  await page.click('[data-test=schedule-save]');
  await page.waitForSelector('[data-test=schedule-today] >> text=Today: team + your own session (double day)');
  const saved = await waitFor(async () => { const [p] = await api('GET', '/api/programs', token); return p.teamDays === 1 << wd ? p : null; });
  assert.equal(saved.trainingDays, 1 << wd, 'own training day stays');

  // Heute: Erinnerung -> Dialog mit Dauer, Härte, wie es lief, Inhalt, Teilnahme
  await page.click('nav >> text=HOME');
  await page.click('[data-test=todo-team]');
  await page.waitForSelector('[data-test=team-modal]');
  await page.click('[data-team-min="75"]');
  await page.click('[data-team-rpe="7"]');
  await page.waitForSelector('[data-test=team-load] >> text=525');
  await page.click('[data-team-quality="6"]');
  await page.click('[data-team-focus="game"]');
  await page.click('[data-team-part="modified"]');
  await page.fill('[data-test=team-notes]', 'Small-sided games, tight calf');
  await page.click('[data-test=team-save]');
  const team = await waitFor(async () => (await api('GET', '/api/workouts/history', token)).find((w) => w.workoutType === 'Team'));
  assert.deepEqual([team.durationSeconds, team.sessionRpe, team.quality, team.sets.length, team.notes], [4500, 7, 6, 0, 'Small-sided games, tight calf']);
  assert.deepEqual({ ...team.team }, { focus: 'game', participation: 'modified' });
  await page.waitForSelector('[data-test=todo-team]', { state: 'detached' });

  // Verlauf: Filter "Team", Zusammenfassung, Bearbeiten öffnet den Team-Dialog (kein zweiter Eintrag)
  await page.click('nav >> text=DATA');
  await openData(page, 'history');
  await page.click('[data-filter=Team]');
  await page.waitForSelector('[data-test=team-summary] >> text=Small-sided games');
  await page.waitForSelector('text=75 min · effort 7/10 · load 525');
  await page.click('article >> button:text-is("Edit")');
  await page.waitForSelector('[data-test=team-modal]');
  await page.click('[data-team-min="90"]');
  await page.click('[data-test=team-save]');
  const edited = await waitFor(async () => { const l = await api('GET', '/api/workouts/history', token); return l.length === 1 && l[0].durationSeconds === 5400 ? l : null; });
  assert.equal(edited[0].team.focus, 'game');

  // Bereich Training: Team mit "erfasst"
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.waitForSelector('[data-test=log-team] >> text=logged');
  assert.deepEqual(errors, []);
  await context.close();
});

test('body, wellness and history: weigh-in with steps, catch up yesterday, undo protein, search and expand history', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `body_${Date.now()}`);
  const day = (n) => { const d = new Date(Date.now() + n * 86400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await page.click('nav >> text=DATA');
  // Der frühere Abschnitt «Athlet» liegt jetzt auf vier Seiten
  for (const [section, cards] of [['sleep', ['sleep-card']], ['tests', ['tests-card']], ['watch', ['health']], ['body', ['body-card', 'body-trends']]]) {
    await openData(page, section);
    for (const card of cards) await page.waitForSelector(`[data-test=data-page] > .frame-sheet > [data-test=${card}]`);
  }
  // Heute wiegen, gestern nachtragen (±0,1 vom letzten Wert)
  await page.fill('[data-test=weight-input]', '76.4');
  await page.click('[data-test=weight-save]');
  await page.waitForSelector('[data-test=weight-latest] >> text=76.4');
  await page.click(`[data-test=body-days] [data-day="${day(-1)}"]`);
  await page.click('button[aria-label="Plus 0.1 kg"]');
  await page.click('button[aria-label="Plus 0.1 kg"]');
  assert.equal(await page.inputValue('[data-test=weight-input]'), '76.6');
  await page.click('[data-test=weight-save]');
  // Eiweiß gestern: Quark + Shake; Shake ändern, löschen, zurückholen, wieder löschen
  await page.click('[data-protein="quark"]');
  await page.click('[data-protein="shake"]');
  assert.equal((await page.textContent('[data-test=protein-today]')).trim(), '54');
  const total = async (n) => page.waitForFunction((v) => document.querySelector('[data-test=protein-today]').textContent.trim() === v, String(n));
  await page.click('[data-test=protein-entry] button:has-text("Shake")');
  await page.fill('[data-test=protein-entry-grams]', '40');
  await page.click('[data-test=protein-entry-save]');
  await total(70);
  await page.click('[data-test=protein-entry] button:has-text("Shake")');
  await page.click('[data-test=protein-entry-delete]');
  await total(30);
  await page.click('[data-test=toast-action]');
  await total(70);
  await page.click('[data-test=protein-entry] button:has-text("Shake")');
  await page.click('[data-test=protein-entry-delete]');
  await total(30);
  const entries = await waitFor(async () => { const l = await api('GET', '/api/protein', token); return l.length === 1 ? l : null; });
  assert.deepEqual([entries[0].day, entries[0].grams, entries[0].food, entries[0].time], [day(-1), 30, 'quark', null]);
  const daily = await waitFor(async () => {
    const l = await api('GET', '/api/daily', token);
    const y = l.find((d) => d.day === day(-1));
    return y?.weightKg === 76.6 && l.find((d) => d.day === day(0))?.weightKg === 76.4 ? l : null;
  });
  assert.ok(daily);
  // Uhr-Anleitung je Marke
  await openData(page, 'watch');
  await page.click('[data-brand=garmin]');
  assert.match(await page.textContent('[data-test=watch-steps]'), /Garmin Connect/);

  // Befinden für gestern nachtragen
  await openPlan(page, 'wellness');
  await page.click('[data-test=check-in-missed]');
  assert.equal(await page.getAttribute(`[data-test=check-in-days] [data-day="${day(-1)}"]`, 'aria-checked'), 'true');
  // Nicht angefasst lässt sich nicht speichern
  assert.equal(await page.isDisabled('[data-test=check-in-save]'), true);
  await page.click('[data-wellness="sleep-2"]');
  assert.equal(await page.isDisabled('[data-test=check-in-save]'), true);
  for (const f of ['energy-3', 'soreness-3', 'mood-4']) await page.click(`[data-wellness="${f}"]`);
  await page.fill('[data-test=check-in-hours]', '6.5');
  await page.click('button:has-text("Save check-in")');
  const wellness = await waitFor(async () => (await api('GET', '/api/wellness', token)).find((w) => w.date === day(-1)));
  assert.equal(wellness.sleep, 2);
  assert.equal(await page.locator('[data-test=check-in-missed]').count(), 0);
  // Schlafstunden landen in der Schlaf-Karte (Woche, Monat, gesamt)
  await page.click('nav >> text=DATA');
  await openData(page, 'sleep');
  await page.waitForSelector('[data-test=sleep-chart]');
  assert.deepEqual(await page.locator('[data-test=sleep-avg]').allInnerTexts(), ['6:30', '6:30', '6:30']);
  await page.click('[data-sleep-range=all]');
  assert.equal(await page.locator('[data-test=sleep-chart] .sleep-bar').count(), 1);

  // Verlauf: zwei Einheiten, neueste offen, Suche
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: new Date(Date.now() - 86400_000).toISOString(), workoutType: 'Gym', durationSeconds: 3600, sessionRpe: 6,
    sets: [{ exerciseId: 1, exerciseName: 'Bench Press', trackingType: 'WeightReps', category: 'Gym', setNumber: 1, weight: 80, reps: 5 }] });
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: new Date().toISOString(), workoutType: 'Football', durationSeconds: 2700, sessionRpe: 5,
    sets: [{ exerciseId: 12, exerciseName: 'Running / Sprints', trackingType: 'DistanceTime', category: 'Football', setNumber: 1, distance: 400, time: 90 }] });
  await page.reload();
  await page.click('nav >> text=DATA');
  await openData(page, 'history');
  await page.waitForSelector('[data-test=history-week]');
  const toggles = page.locator('[data-test=history-toggle]');
  assert.equal(await toggles.count(), 2);
  assert.equal(await toggles.nth(0).getAttribute('aria-expanded'), 'true');
  assert.equal(await toggles.nth(1).getAttribute('aria-expanded'), 'false');
  await toggles.nth(1).click();
  await page.waitForSelector('.hist-set >> text=80 kg × 5');
  await page.fill('[data-test=history-search]', 'bench');
  assert.equal(await page.locator('[data-test=history-toggle]').count(), 1);
  await page.fill('[data-test=history-search]', 'zzz');
  await page.waitForSelector('text=Nothing found.');
  await page.fill('[data-test=history-search]', '');
  await page.click('[data-filter=Gym]');
  assert.equal(await page.locator('[data-test=history-toggle]').count(), 1);
  assert.deepEqual(errors, []);
});

test('guided test day: warm-up, attempts with rest, resume after reload, 30-15 with beeps, best values saved', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `testday_${Date.now()}`);
  await page.clock.install();
  await page.click('nav >> text=DATA');
  await openData(page, 'tests');
  await page.click('[data-test=tests-day]');
  await page.waitForSelector('[data-test=test-day-setup]');
  await page.click('[data-pick=agility]'); // abwählen
  await page.click('[data-endurance=ift]');
  assert.match(await page.textContent('[data-test=test-day-plan]'), /Jump \(CMJ\) → Sprint 10\/30 m → 30-15 IFT/);
  await page.click('[data-test=test-day-start]');
  // Aufwärmen: Zeit-Schritt läuft von selbst weiter
  await page.waitForSelector('[data-test=test-day-warmup]');
  assert.equal(await page.textContent('[data-test=warmup-step]'), 'Easy jog');
  await page.clock.runFor(181_000);
  await waitFor(async () => (await page.textContent('[data-test=warmup-step]')) === 'Dynamic mobility');
  await page.click('[data-test=warmup-skip]');
  // Sprung: drei Versuche, Pause nach jedem außer dem letzten; Flugzeit wird in cm umgerechnet
  await page.fill('[data-attempt-input=cmj]', '38.5');
  await page.click('[data-test=attempt-save]');
  await page.waitForSelector('[data-test=test-day-rest]');
  assert.equal(await page.textContent('[data-test=rest-next]'), 'Attempt 2 of 3');
  await page.clock.runFor(61_000);
  await page.waitForSelector('[data-test=test-block-cmj]');
  await page.click('[data-test=test-block-cmj] [role=radio] >> nth=1');
  await page.fill('#td-flight', '580');
  await page.click('[data-test=attempt-save]');
  await page.click('[data-test=rest-skip]');
  await page.fill('[data-attempt-input=cmj]', '120');
  await page.click('[data-test=attempt-save]');
  assert.match(await page.textContent('[role=alert]'), /out of range/);
  await page.fill('[data-attempt-input=cmj]', '40');
  await page.click('[data-test=attempt-save]');
  await page.waitForSelector('[data-test=block-done]');
  assert.match(await page.textContent('[data-test=block-done]'), /41\.3/); // 580 ms -> 41,3 cm ist der beste
  await page.click('[data-test=block-next]');
  await page.click('[data-test=rest-skip]');
  await page.fill('[data-attempt-input=sprint10]', '1.84');
  await page.fill('[data-attempt-input=sprint30]', '4.30');
  await page.click('[data-test=attempt-save]');
  // Neu laden mitten in der Pause: alles noch da, Pause läuft weiter
  await page.reload();
  await page.waitForSelector('[data-test=today-todo]');
  assert.match(await page.textContent('[data-test=todo-tests]'), /Continue test day/);
  await page.click('[data-test=todo-tests]');
  await page.waitForSelector('[data-test=test-day-rest]');
  await page.click('[data-test=rest-skip]');
  await page.fill('[data-attempt-input=sprint10]', '1.80');
  await page.fill('[data-attempt-input=sprint30]', '4.33');
  await page.click('[data-test=attempt-save]');
  await page.click('[data-test=rest-skip]');
  await page.click('[data-test=block-next]');
  // 30-15 IFT: 5 s Countdown, Stufe 1 (8 km/h), dann 8,5 km/h; Stopp in Stufe 3 -> 8,5 km/h geschafft
  await page.waitForSelector('[data-test=test-day-rest]');
  await page.click('[data-test=rest-skip]');
  await page.click('[data-test=endurance-start]');
  await page.clock.runFor(5_500);
  assert.equal((await page.textContent('[data-test=endurance-level]')).trim(), '8.0');
  await page.clock.runFor(31_000);
  assert.equal((await page.textContent('[data-test=endurance-phase]')).trim(), 'Rest');
  await page.clock.runFor(60_000);
  assert.equal((await page.textContent('[data-test=endurance-level]')).trim(), '9.0');
  await page.click('[data-test=endurance-miss]');
  await page.click('[data-test=endurance-miss]');
  await page.click('[data-test=endurance-miss]');
  await page.waitForSelector('[data-test=endurance-result]');
  assert.match(await page.textContent('[data-test=endurance-result]'), /8\.5/);
  await page.click('[data-test=endurance-save]');
  await page.click('[data-test=block-next]');
  await page.waitForSelector('[data-test=test-day-summary]');
  assert.equal(await page.locator('[data-summary]').count(), 4);
  // Offline speichern: lokal sofort da, beim Wiederverbinden auf dem Server
  await page.context().setOffline(true);
  await page.click('[data-test=summary-save]');
  await page.clock.runFor(1500);
  assert.equal((await api('GET', '/api/fitness-tests', token)).length, 0);
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const saved = await waitFor(async () => { const l = await api('GET', '/api/fitness-tests', token); return l.length === 4 ? l : null; });
  const byTest = Object.fromEntries(saved.map((x) => [x.test, x]));
  assert.equal(byTest.cmj.value, 41.3);
  assert.equal(byTest.sprint10.value, 1.8);
  assert.equal(byTest.sprint30.value, 4.3);
  assert.equal(byTest.ift.value, 8.5);
  assert.equal(byTest.cmj.notes, '3x: 38.5 / 41.3 / 40.0');
  await page.clock.runFor(1000); // Ausblenden
  assert.equal(await page.locator('[data-test=test-day]').count(), 0);
  await page.click('nav >> text=DATA');
  await openData(page, 'tests');
  assert.match(await page.textContent('[data-test-id=cmj] [data-test=test-value]'), /41\.3/);
  assert.match(await page.textContent('[data-test=tests-day]'), /Test day/);
  assert.deepEqual(errors, []);
});

// Barrierefreiheit-Grundcheck: Bedienelemente mit Namen, Felder mit Label, keine doppelten IDs, Tippflächen >= 24 px
const A11Y = () => {
  const out = [];
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || (el.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ') || el.textContent || '').trim();
  for (const el of document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=radio], [role=switch]')) {
    if (!visible(el)) continue;
    if (!name(el)) out.push(`no name: <${el.tagName.toLowerCase()} class="${String(el.className.baseVal ?? el.className).slice(0, 60)}">`);
    const r = el.getBoundingClientRect();
    if (el.tagName === 'BUTTON' && (r.height < 24 || r.width < 24) && !el.closest('.week-strip')) out.push(`tiny target ${Math.round(r.width)}x${Math.round(r.height)}: "${name(el).slice(0, 25)}"`);
  }
  for (const el of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
    if (!visible(el)) continue;
    const ok = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label') || el.getAttribute('title');
    if (!ok) out.push(`no label: <${el.tagName.toLowerCase()} type=${el.type} placeholder="${el.placeholder || ''}">`);
  }
  const ids = {};
  for (const el of document.querySelectorAll('[id]')) ids[el.id] = (ids[el.id] || 0) + 1;
  for (const [id, n] of Object.entries(ids)) if (n > 1) out.push(`duplicate id: ${id}`);
  for (const el of document.querySelectorAll('img:not([alt])')) if (visible(el)) out.push('img without alt');
  return [...new Set(out)];
};

test('no cut-off words: section title, tab bars and chart labels fit on every phone width, language and theme; offline too', async () => {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const token = await register(page, `fit_${Date.now()}`);
  await api('POST', '/api/workouts', token, { clientId: crypto.randomUUID(), date: new Date(Date.now() - 3600_000).toISOString(), workoutType: 'Gym', durationSeconds: 3600, sessionRpe: 7, sets: [{ exerciseId: 1, setNumber: 1, weight: 60, reps: 8 }] });
  const THEMES = ['sky', 'redmoon', 'matchday', 'pitch', 'clean', 'midnight', 'mono', 'striker', 'halloween'];
  const cut = new Set();
  for (const lang of ['ru', 'de', 'en']) {
    await page.evaluate((l) => localStorage.setItem('sprintlog:locale', l), lang);
    await page.reload();
    await page.waitForSelector('[data-test=coach-ask]');
    for (const offline of [false, true]) {
      await context.setOffline(offline);
      await page.waitForSelector(`[data-test=sync-pill].is-${offline ? 'red' : 'green'}`);
      for (let i = 0; i < 4; i++) {
        await page.locator('[data-test=main-tabs] [role=tab]').nth(i).tap();
        if (i === 3) { await page.waitForSelector('[data-test=data-tiles]'); await openData(page, 'overview'); await page.waitForSelector('[data-test=weekly-metric]'); }
        for (const width of [320, 360, 375, 393, 430]) {
          await page.setViewportSize({ width, height: 852 });
          const found = await page.evaluate(async (themes) => {
            const out = [];
            const range = document.createRange();
            const textWidth = (el) => { range.selectNodeContents(el); return range.getBoundingClientRect().width; };
            for (const theme of themes) {
              document.documentElement.dataset.theme = theme;
              await document.fonts.ready;
              const title = document.querySelector('[data-test=app-title]');
              if (title.scrollWidth > title.clientWidth) out.push(`${theme}: title ${title.textContent}`);
              for (const b of document.querySelectorAll('[data-test=main-tabs] [role=tab], [data-test=weekly-metric] button')) {
                const label = b.querySelector('.tab-label') ?? b;
                if (textWidth(label) > b.clientWidth || label.scrollWidth > label.clientWidth) out.push(`${theme}: ${label.textContent}`);
              }
              for (const el of document.querySelectorAll('.quick b, .quick small, .last-result')) {
                const text = (range.selectNodeContents(el), range.getBoundingClientRect());
                if (text.left < 0 || text.right > innerWidth) out.push(`${theme}: ${el.textContent}`);
              }
              if (document.documentElement.scrollWidth > innerWidth) out.push(`${theme}: page scrolls sideways`);
            }
            return out;
          }, THEMES);
          for (const f of found) cut.add(`${lang} ${width} ${f}`);
        }
      }
    }
    await context.setOffline(false);
  }
  assert.deepEqual([...cut], []);
  // Der Coach ist nur noch ein Symbol: Name für Screenreader und eine Fläche, die der Daumen trifft
  assert.equal(await page.getAttribute('[data-test=coach-ask]', 'aria-label'), 'Ask the coach');
  const box = await page.locator('[data-test=coach-ask]').boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44, 'coach button is big enough');
  assert.deepEqual(errors, []);
  await context.close();
});

test('accessibility basics on the main screens (names, labels, unique ids, tap targets)', async () => {
  const { page, errors } = await newPage();
  const found = {};
  const check = async (screen) => { await page.waitForTimeout(400); const r = await page.evaluate(A11Y); if (r.length) found[screen] = r; };
  await page.goto(BASE);
  await check('login');
  await register(page, `a11y_${Date.now()}`);
  await check('start');
  for (const label of ['TRAINING', 'PLAN', 'DATA']) { await page.click(`nav >> text=${label}`); await check(label); }
  for (const section of await page.$$eval('[data-section]', (all) => all.map((b) => b.dataset.section))) { await openData(page, section); await check(`data ${section}`); }
  await page.click('button[aria-label=Settings]');
  await page.waitForSelector('[data-settings-page]'); await check('settings');
  for (const section of ['profile', 'training', 'look', 'reminders', 'data', 'account']) {
    await page.click(`[data-settings-page=${section}]`); await check(`settings ${section}`); await page.click('[data-test=settings-back]');
  }
  await page.click('[data-test=settings] button[aria-label="Close"]');
  await openData(page, 'tests');
  await page.click('[data-test=tests-day]'); await check('test day setup');
  await page.click('[data-test=test-day-start]'); await check('warm-up');
  await page.click('[data-test=warmup-skip]'); await check('attempts');
  await page.click('[data-test=block-skip]'); await check('rest');
  await page.click('[data-test=test-day-close]');
  await page.click('[data-test=tests-new]'); await check('tests sheet');
  assert.deepEqual(found, {});
  assert.deepEqual(errors, []);
});

/** Bisheriger Nutzer mit Plan heute, Routine und Eiweiß - für die Prüfungen der «Главная». */
async function homeWithPlan(page, token, name) {
  const wd = (new Date().getDay() + 6) % 7;
  const plan = await api('POST', '/api/programs', token, { name: 'Plan', goal: 'Strength', weeks: 6, days: [{ name, exercises: [{ exerciseId: 1, sets: 3, repsMin: 5, repsMax: 5 }] }] });
  await api('POST', `/api/programs/${plan.id}/activate`, token);
  await api('PUT', `/api/programs/${plan.id}/schedule`, token, { trainingDays: 1 << wd, matchDays: 0 });
  const day = new Date().toLocaleDateString('sv');
  await api('PUT', '/api/routines/rt-e2ehome01', token, { title: 'Hip stretch', kind: 'mobility', days: 127, timesPerDay: 3, times: [], startDate: day, endDate: null, reason: null, steps: [{ name: 'Hip flexor', dose: null }], source: 'user', doneDates: [day] });
  await api('PUT', '/api/protein/pe-e2ehome01', token, { day, grams: 45, food: 'Shake', time: '09:00' });
}

test('Home: heading, main button, the week with dates and three numbers fit on the first screen of an iPhone, in ru and de, with long names', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  const token = await register(page, `sky_${Date.now()}`);
  await homeWithPlan(page, token, 'Oberkörper Zugbewegungen und Rumpfstabilität');
  const cut = [];
  for (const [device, height, insets] of [['home screen app', 844, { top: 59, bottom: 34 }], ['Safari', 664, { top: 0, bottom: 0 }]]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await page.setViewportSize({ width: 390, height });
    for (const lang of ['ru', 'de']) {
      await page.evaluate((l) => localStorage.setItem('sprintlog:locale', l), lang);
      await page.reload();
      await page.waitForSelector('[data-number=protein]');
      await page.waitForSelector('[data-test=page-picture]', { state: 'attached' });
      cut.push(...await page.evaluate((where) => {
        const out = [];
        const nav = document.querySelector('[data-test=main-tabs]').getBoundingClientRect().top;
        for (const sel of ['[data-test=today-title]', '.today-cta', '[data-test=home-numbers]', '[data-test=week-strip] .week-date']) {
          const r = document.querySelector(sel).getBoundingClientRect();
          if (r.top < 0 || r.bottom > nav) out.push(`${where}: ${sel} ends at ${Math.round(r.bottom)}, tab bar starts at ${Math.round(nav)}`);
        }
        const title = document.querySelector('[data-test=today-title]');
        if (title.scrollWidth > title.clientWidth) out.push(`${where}: heading cut off`);
        // Das Motiv (endet bei 72 % der Bildhöhe) wird nicht vom Text verdeckt
        const pic = document.querySelector('[data-test=page-picture]').getBoundingClientRect();
        const shown = Math.max(pic.height, pic.width * 1.25);
        const motif = pic.bottom - shown * 0.28;
        const text = document.querySelector('.pic-text').getBoundingClientRect().top;
        if (motif > text + 8) out.push(`${where}: picture ends at ${Math.round(motif)}, text starts at ${Math.round(text)}`);
        if (document.querySelectorAll('h1').length !== 1) out.push(`${where}: more than one main heading`);
        return out;
      }, `${device} ${lang}`));
    }
  }
  assert.deepEqual(cut, []);
  // Zahlen und derselbe Weg wie die bisherigen Zeilen
  assert.equal(await page.textContent('[data-number=routines] b'), '1/3');
  await page.tap('[data-number=routines]');
  await page.waitForSelector('[data-test=routine-today-steps]');
  assert.equal((await api('GET', '/api/routines', token))[0].doneDates.length, 1, 'a tap on the number changes no data');
  await page.tap('[data-number=protein]');
  await page.waitForSelector('[data-test=protein-today]');
  await page.locator('[data-test=main-tabs] [role=tab]').first().tap();
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'coming back does not jump to the routine again');
  await page.tap('[data-number=readiness]');
  await page.waitForSelector('[data-wellness="sleep-4"]');
  assert.deepEqual(errors, []);
  await context.close();
});

test('look: four modes in the settings colour the whole app, the picture is only decoration', async () => {
  const { page, errors, context } = await newPage();
  await page.clock.setFixedTime(new Date(2026, 11, 25, 12, 0));
  await register(page, `mode_${Date.now()}`);
  const root = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, scheme: document.documentElement.dataset.scheme }));
  assert.deepEqual(await root(), { theme: 'sky', scheme: 'light' }, 'auto at noon');
  const picture = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-test=page-picture]'), '::before').backgroundImage.match(/(\w+-(?:day|night))/)?.[1]);
  assert.equal(await picture(), 'home-day');
  // Abends (zurück in der App): dunkel, Nachtbild
  await page.clock.setFixedTime(new Date(2026, 11, 25, 20, 0));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.documentElement.dataset.scheme === 'dark');
  assert.equal(await picture(), 'home-night');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-test=page-picture]')).pointerEvents), 'none', 'the picture takes no taps');

  await openSettings(page, 'look');
  for (const [mode, theme, scheme] of [['day', 'sky', 'light'], ['night', 'sky', 'dark'], ['red', 'redmoon', 'dark'], ['auto', 'sky', 'dark']]) {
    await page.click(`[data-sky-option=${mode}]`);
    assert.deepEqual(await root(), { theme, scheme }, mode);
    assert.equal(await page.getAttribute(`[data-sky-option=${mode}]`, 'aria-checked'), 'true');
  }
  assert.match(await page.textContent('[data-test=picture-note]'), /made with AI/);
  await page.click('[data-sky-option=red]');
  await page.reload();
  await page.waitForSelector('[data-test=page-picture]', { state: 'attached' });
  assert.equal(await picture(), 'home-night', 'the red moon tints the night picture');
  // Jede Seite hat ihr eigenes Bild
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  await page.waitForSelector('[data-test=training-start]');
  assert.equal(await picture(), 'general-night', 'no plan yet: the general picture');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=2');
  await page.waitForSelector('[data-test=plan-week]');
  assert.equal(await picture(), 'plan-night');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=3');
  await page.waitForSelector('.data-top');
  assert.equal(await picture(), 'data-night');
  await page.click('[data-test=main-tabs] [role=tab] >> nth=0');
  // Ohne Netz: das Bild kommt aus dem Vorrat, auch das des anderen Modus
  await page.evaluate(() => navigator.serviceWorker.ready);
  const stored = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat().filter((u) => u.endsWith('.webp')));
  assert.deepEqual(stored.map((u) => u.match(/\w+-(?:day|night)/)[0]).sort(), ['coach', 'core', 'data', 'field', 'general', 'home', 'legs', 'login', 'plan', 'press', 'pull'].flatMap((n) => [`${n}-day`, `${n}-night`]));
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => window.__cspViolations), []);
  await context.close();
});

test('update: an unchanged picture comes from the old version\'s cache, a broken entry is fetched again', async () => {
  const { page, context } = await newPage();
  await register(page, `pic_${Date.now()}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Alte Version nachstellen: ihr Vorrat hat das Nachtbild (hier erkennbar markiert) und beim Tagbild versehentlich HTML
  await page.evaluate(async () => {
    const [name] = await caches.keys();
    const urls = (await (await caches.open(name)).keys()).map((r) => r.url).filter((u) => u.endsWith('.webp'));
    await (await navigator.serviceWorker.getRegistration()).unregister();
    await caches.delete(name);
    const old = await caches.open('sprintlog-old');
    for (const u of urls) await old.put(u, u.includes('night') ? new Response('kept', { headers: { 'content-type': 'image/webp' } }) : new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  });
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready); // erst nach vollständigem Vorrat aktiv
  const got = await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find((k) => k !== 'sprintlog-old'));
    const out = {};
    for (const r of await cache.keys()) if (r.url.endsWith('.webp')) { const x = await cache.match(r); out[r.url.match(/\w+-(?:day|night)/)[0]] = [x.headers.get('content-type'), (await x.blob()).size]; }
    return out;
  });
  assert.equal(Object.keys(got).length, 22);
  for (const [name, [type, size]] of Object.entries(got)) {
    if (name.endsWith('night')) assert.deepEqual([type, size], ['image/webp', 4], `${name}: kept, not downloaded again`);
    else assert.ok(type === 'image/webp' && size > 10000, `${name}: the broken entry was replaced`);
  }
  await context.close();
});

test('home screen app on iOS 26: header text, settings, first questions and messages stand below the blur of the system', async () => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const NOTCH = 50;
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: NOTCH, bottom: 34 } });
  await registerWithCodes(page, `edge_${Date.now()}`, { onboarding: true });
  const middle = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return Math.round(b.y + b.height / 2) - NOTCH; };
  await page.waitForSelector('[data-test=onboarding-skip]');
  await page.waitForTimeout(400);
  assert.ok(await middle('[data-test=onboarding-skip]') >= 40, 'first questions');
  await page.click('[data-test=onboarding-skip]');
  await page.click('[data-test=tour-finish]');
  for (const i of [0, 1, 2, 3]) {
    await page.locator('[data-test=main-tabs] [role=tab]').nth(i).tap();
    await page.waitForTimeout(150);
    for (const sel of ['[data-test=app-title]', '.app-header .header-btn']) assert.ok(await middle(sel) >= 44, `tab ${i}: ${sel} ${await middle(sel)}`);
    const gap = await page.evaluate(() => document.querySelector('main :is(h1, h2, h3, .pic-text)').getBoundingClientRect().top - document.querySelector('.app-header').getBoundingClientRect().bottom);
    assert.ok(gap >= 24, `tab ${i}: first text ${gap}px below the header`);
  }
  await page.locator('.app-header .header-btn').last().tap();
  await page.waitForSelector('.settings-panel');
  await page.waitForTimeout(400);
  assert.ok(await middle('.settings-panel .app-header-row button') >= 44, 'settings');
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.toast-stack')).top)) >= NOTCH + 36, 'messages');
  await context.close();
});

test('sign-in screen: photo above, the whole form fits without scrolling, header readable on the photo (ru, de, day and night)', async () => {
  const { page, errors, context } = await newPage();
  const lab = await (await browser.newContext()).newPage();
  const cdp = await context.newCDPSession(page);
  const bad = [];
  for (const [w, h, top] of [[393, 852, 59], [375, 812, 50], [360, 640, 0]]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom: top ? 34 : 0 } });
    await page.setViewportSize({ width: w, height: h });
    for (const [theme, scheme, lang] of [['sky', 'light', 'de'], ['sky', 'dark', 'ru'], ['redmoon', 'dark', 'ru']]) {
      await page.goto(BASE);
      await page.evaluate(([t, s, l]) => { localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: t, scheme: s, v: 3 })); localStorage.setItem('sprintlog:locale', l); }, [theme, scheme, lang]);
      await page.reload();
      await page.waitForSelector('#auth-user');
      const what = `${w}x${h} ${theme} ${scheme}`;
      const m = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        return { wide: document.documentElement.scrollWidth - innerWidth, button: box('button[type=submit]').bottom, photo: box('.login-sheet').top, left: box('[data-test=login-picture]').left, right: box('[data-test=login-picture]').right };
      });
      if (m.wide > 0 || m.left !== 0 || m.right !== w) bad.push(`${what}: photo ${m.left}-${m.right}, ${m.wide}px too wide`);
      if (m.button > h) bad.push(`${what}: button ends at ${m.button}`);
      if (m.photo < 230) bad.push(`${what}: photo only ${m.photo}px`);
      const head = page.locator('.login-head > *');
      for (const i of [0, 1]) {
        const el = head.nth(i);
        const clip = await el.boundingBox();
        const color = await el.evaluate((e) => { const c = getComputedStyle(e).color; e.style.visibility = 'hidden'; return c; });
        const png = (await page.screenshot({ clip })).toString('base64');
        const c = await lab.evaluate(minContrast, [png, color]);
        if (c < 4.5) bad.push(`${what}: header ${i} ${c.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('coach picture: first questions and empty chat only, the chat says an AI answers, controls stay readable', async () => {
  const { page, errors, context } = await newPage();
  const lab = await (await browser.newContext()).newPage();
  const picture = page.locator('[data-test=coach-picture]');
  await page.setViewportSize({ width: 390, height: 844 });
  await registerWithCodes(page, `coachpic_${Date.now()}`, { onboarding: true });
  await page.waitForSelector('[data-test=coach-picture]');
  await page.click('[data-sport=football]');
  // «Hauptziel» hat die meisten Antworten: dort steht die Tribüne hinter «Zurück» und «Überspringen»
  const bad = [];
  for (const [theme, scheme] of [['sky', 'light'], ['sky', 'dark'], ['redmoon', 'dark']]) {
    await page.evaluate(([t, s]) => localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: t, scheme: s, v: 3 })), [theme, scheme]);
    await page.reload();
    await page.click('[data-sport=football]');
    await page.waitForSelector('[data-focus]');
    for (const height of [640, 844]) {
      await page.setViewportSize({ width: height === 640 ? 360 : 390, height });
      await page.waitForTimeout(400); // Fenster fertig eingeblendet
      for (const sel of ['[data-test=onboarding-back]', '[data-test=onboarding-skip]', '#onboarding-title']) {
        const el = page.locator(sel);
        const clip = await el.boundingBox();
        const color = await el.evaluate((e) => { const c = getComputedStyle(e).color; e.style.visibility = 'hidden'; return c; });
        const png = (await page.screenshot({ clip })).toString('base64');
        await el.evaluate((e) => { e.style.visibility = ''; });
        const c = await lab.evaluate(minContrast, [png, color]);
        if (c < 4.5) bad.push(`${theme} ${scheme} ${height} ${sel}: ${c.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(bad, []);
  await page.click('[data-test=onboarding-skip]');
  await page.click('[data-test=tour-finish]');
  await page.click('[data-test=coach-ask]');
  await page.waitForSelector('[data-test=ai-chat]');
  assert.match(await page.innerText('[data-test=ai-empty]'), /An AI answers here, not a person/);
  await page.waitForFunction(() => document.querySelector('[data-test=coach-picture]')?.getBoundingClientRect().height > 150);
  // Das Bild schließt an den Kopf des Fensters an, und beim ausführlichen Modus (mehr Text unten) bleibt es stehen
  const starts = () => page.evaluate(() => Math.round(document.querySelector('[data-test=coach-picture]').getBoundingClientRect().top - document.querySelector('[data-test=ai-chat] header').getBoundingClientRect().bottom));
  assert.equal(await starts(), 0);
  await page.click('[data-test=ai-mode-deep]');
  assert.ok(await picture.isVisible(), 'picture stays in the detailed mode');
  assert.equal(await starts(), 0);
  // Tastatur offen (lib/scrollLock setzt das Merkmal) oder kein Platz: kein Bild, alle Fragen bleiben erreichbar
  await page.evaluate(() => { document.documentElement.dataset.keyboard = ''; });
  assert.equal(await picture.isVisible(), false);
  await page.evaluate(() => { delete document.documentElement.dataset.keyboard; });
  await page.setViewportSize({ width: 360, height: 640 });
  assert.equal(await picture.isVisible(), false);
  assert.equal(await page.locator('[data-suggestion]').count(), 5);
  // Letzter Vorschlag per Wischen, danach ein Gespräch: das Bild ist weg
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-suggestion=plateau]');
  await page.waitForSelector('[data-role=assistant]');
  assert.equal(await picture.count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => window.__cspViolations), []);
  await context.close();
  await lab.context().close();
});

test('swipe between the four tabs: neighbours only, not on inner pages, chips, the left edge or during a session', async () => {
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const tp = await touch.newPage();
  const errors = [];
  tp.on('pageerror', (e) => errors.push(e.message));
  await register(tp, `tabs_${Date.now()}`);
  const cdp = await touch.newCDPSession(tp);
  const swipe = async (x1, x2, y, y2 = y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + ((x2 - x1) * i) / 8, y: y + ((y2 - y) * i) / 8 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tp.waitForTimeout(1200); // Chromium verwirft Tipper kurz nach einem Wisch (auch auf einer leeren Seite)
  };
  const active = () => tp.$$eval('[data-test=main-tabs] [role=tab]', (x) => x.findIndex((e) => e.getAttribute('aria-selected') === 'true'));
  const tab = (i) => tp.tap(`[data-test=main-tabs] [role=tab] >> nth=${i}`);
  const at = async (expected, what) => assert.equal(await active(), expected, what);

  await swipe(60, 330, 250);
  await at(0, 'nothing before the first tab');
  for (const n of [1, 2, 3, 3]) { await swipe(330, 60, 250); await at(n, 'next'); }
  // Mitten im Ziehen: beide Seiten nebeneinander, der Finger liegt noch, danach zurückgelegt = bleiben
  await tp.evaluate(() => window.scrollTo(0, 200));
  const y0 = await tp.evaluate(() => scrollY);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 60, y: 250 }] });
  for (const x of [80, 120, 160, 200, 208]) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 250 }] }); await tp.waitForTimeout(20); }
  const mid = await tp.evaluate(() => [...document.querySelectorAll('[data-pane]')].map((e) => [e.dataset.pane, Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().top)]));
  assert.deepEqual(mid.map((x) => x[0]), ['Data', 'Plan']);
  assert.equal(mid[0][1] - mid[1][1], 390, 'side by side');
  assert.equal(mid[1][2] - mid[0][2], y0, 'the neighbour starts at its top');
  assert.equal(await tp.evaluate(() => document.documentElement.scrollWidth), 390, 'nothing sticks out');
  for (const x of [160, 100, 80]) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 250 }] }); await tp.waitForTimeout(20); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await tp.waitForTimeout(1200);
  await at(3, 'put back');
  assert.deepEqual(await tp.evaluate(() => [scrollY, document.querySelectorAll('[data-pane]').length, 'dragging' in document.documentElement.dataset]), [y0, 1, false]);
  await tp.waitForSelector('[data-test=data-tiles]');
  for (const n of [2, 1, 0]) { await swipe(60, 330, 250); await at(n, 'back'); }
  await swipe(300, 240, 300, 600);
  await at(0, 'scrolling is no swipe');
  await tab(2);
  await swipe(20, 330, 250); // noch weiter außen blättert Chromium selbst zurück
  await at(2, 'left edge belongs to the back gesture of the phone');

  // Innere Seite: weiter tut nichts, zurück heißt «Zurück»; danach geht es zwischen den Hauptseiten weiter
  await tp.tap('[data-plan-row=goals]');
  await tp.waitForSelector('[data-page=goals]');
  await swipe(330, 60, 500);
  await at(2, 'inner page');
  assert.ok(await tp.isVisible('[data-page=goals]'), 'the page stays open');
  await swipe(60, 330, 500);
  await tp.waitForSelector('[data-test=plan-week]');
  await at(2, 'back to the week, not to the tab before');

  // Check-in geöffnet und ohne «Abbrechen» verlassen: der nächste Wisch zum Plan zeigt die Woche, nicht wieder die Eingabe
  await tp.tap('[data-plan-row=wellness]');
  await tp.tap('[data-test=check-in]');
  await tp.tap('[data-wellness=sleep-4]');
  await swipe(60, 330, 500);
  await tp.waitForSelector('[data-test=plan-week]');
  await swipe(60, 330, 250);
  await swipe(330, 60, 250);
  await at(2, 'on the plan again');
  assert.equal(await tp.locator('[data-page=wellness]').count(), 0, 'the check-in does not open by itself');
  // Angefangene Antworten sind noch da
  await tp.tap('[data-plan-row=wellness]');
  assert.equal(await tp.getAttribute('[data-wellness=sleep-4]', 'aria-checked'), 'true');
  await swipe(60, 330, 500);

  await tab(1);
  await tp.tap('[data-test=open-catalog]');
  await tp.waitForSelector('[data-test=catalog-back]');
  await swipe(60, 330, 170);
  await tp.waitForSelector('[data-test=start-session]');
  await at(1, 'back from the catalogue');

  // Eine Reihe, die selbst seitlich läuft, wechselt nichts
  await tab(0);
  await tp.evaluate(() => { const row = document.createElement('div'); row.dataset.ownSwipe = ''; row.style.cssText = 'position:relative;z-index:9;height:300px'; document.querySelector('main').prepend(row); });
  await swipe(330, 60, 200);
  await at(0, 'a scrolling row keeps its swipe');

  // Laufende Einheit: kein Wechsel, der Wisch gehört den Sätzen
  await tab(1);
  await tp.tap('[data-test=start-session]'); // ohne Plan: leere Einheit, die Auswahl geht gleich auf
  await tp.fill('[data-test=picker-search]', 'bench');
  await tp.click('[role=option]:has-text("Bench Press")');
  await tp.click('[data-test=picker-add]');
  await tp.waitForSelector('[data-block]');
  await tp.waitForTimeout(400);
  await swipe(330, 60, 200);
  await at(1, 'not during a session');
  assert.deepEqual(errors, []);
  await touch.close();
});

test('iPhone: windows with a date only scroll up and down, no scroll bar, page keeps the full screen height below a window', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `iphone_${Date.now()}`);
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } });
  // Als App gestartet lässt sich im Test nicht nachstellen: wenigstens steht die Regel für die volle Höhe im fertigen CSS
  const full = await page.evaluate(() => [...document.styleSheets].flatMap((x) => [...x.cssRules]).filter((r) => r instanceof CSSMediaRule && r.conditionText === '(display-mode: standalone)').map((r) => r.cssText).join());
  assert.match(full, /html \{ min-height: min\(100lvh, .*safe-area-inset-top/);
  await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
  for (const kind of ['match', 'team']) {
    await page.click(`[data-test=log-${kind}]`);
    await page.waitForSelector('[role=dialog][aria-modal=true]');
    await page.waitForFunction(() => 'scrollLocked' in document.documentElement.dataset);
    const got = await page.evaluate(() => {
      const panel = document.querySelector('[role=dialog][aria-modal=true]');
      const date = panel.querySelector('input[type=datetime-local]');
      const [p, d] = [getComputedStyle(panel), getComputedStyle(date)];
      return { x: p.overflowX, bar: p.scrollbarWidth, bottom: parseFloat(p.paddingBottom) >= 34, look: d.appearance, min: d.minWidth, box: d.boxSizing,
        inside: date.getBoundingClientRect().right <= panel.getBoundingClientRect().right - 16, wide: panel.scrollWidth - panel.clientWidth };
    });
    assert.deepEqual(got, { x: 'hidden', bar: 'none', bottom: true, look: 'none', min: '0px', box: 'border-box', inside: true, wide: 0 }, kind);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role=dialog][aria-modal=true]', { state: 'detached' });
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('exercise card: three tabs, everything reachable, the window keeps its height, nothing sticks out (de, ru)', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `card_${Date.now()}`);
  const bad = [];
  for (const lang of ['ru', 'de']) {
    await page.evaluate((l) => localStorage.setItem('sprintlog:locale', l), lang);
    await page.reload();
    await page.click('[data-test=main-tabs] [role=tab] >> nth=1');
    await page.click('[data-test=start-session]');
    await page.fill('[data-test=picker-search]', 'bench press');
    await page.click('[data-info="1"]');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 760 });
      const heights = [];
      for (const key of ['how', 'muscles', 'numbers']) {
        await page.click(`[data-info-tab=${key}]`);
        heights.push((await page.locator('[data-test=exercise-info]').boundingBox()).height);
        bad.push(...await page.evaluate((at) => [...document.querySelectorAll('[data-test=exercise-info] :is(button, dt, dd, h2, h3, li, p, a)')]
          .filter((e) => e.getBoundingClientRect().right > innerWidth || e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline').map((e) => `${at}: ${e.textContent.trim().slice(0, 40)}`), `${lang} ${width} ${key}`));
      }
      assert.equal(new Set(heights.map(Math.round)).size, 1, `same height ${heights}`);
    }
    await page.waitForSelector('[data-test=info-set-goal]');
    await page.waitForSelector('[data-number=tracked]');
    // Pfeiltasten wie bei Reitern üblich, am Ende wieder von vorn
    await page.focus('[data-info-tab=numbers]');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.infoTab), 'how');
    // Lange Anleitung gescrollt, Reiter gewechselt: der Inhalt beginnt unter den Reitern
    await page.locator('[data-howto=start]').scrollIntoViewIfNeeded();
    await page.click('[data-info-tab=muscles]');
    assert.ok(await page.isVisible('[data-meta=equipment]'));
    // Passende Übung öffnen: wieder bei der Ausführung
    await page.click('[data-pair] >> nth=0');
    await page.waitForSelector('[data-info-tab=how][aria-selected=true]');
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('inner pages: name with the way back on top, one sheet below, nothing sticks out (de, ru)', async () => {
  const { page, errors, context } = await newPage();
  await register(page, `inner_${Date.now()}`);
  const bad = [];
  const check = async (where) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      bad.push(...await page.evaluate(([at, w]) => {
        const out = [];
        const back = document.querySelector('.sub-page h1 [data-back]').getBoundingClientRect();
        const sheet = document.querySelector('.sub-page > .frame-sheet').getBoundingClientRect();
        if (back.height < 44) out.push(`${at} ${w}: back ${back.height}px`);
        if (document.querySelectorAll('.sub-page h1').length !== 1) out.push(`${at} ${w}: not one h1`);
        if (sheet.bottom < innerHeight - 1) out.push(`${at} ${w}: sheet ends at ${sheet.bottom}`);
        if (document.documentElement.scrollWidth > innerWidth) out.push(`${at} ${w}: scrolls sideways`);
        for (const el of document.querySelectorAll('.sub-page h1 span:not(.sr-only), .sub-page .btn-secondary, .sub-page .btn-ghost, .sub-page .cyber-btn, .sub-page .cyber-outline-btn')) {
          const r = el.getBoundingClientRect();
          if (r.right > innerWidth || el.scrollWidth > el.clientWidth + 1 && el.clientWidth) out.push(`${at} ${w}: ${el.textContent.trim()}`);
        }
        return out;
      }, [where, width]));
    }
  };
  for (const lang of ['de', 'ru']) {
    await page.evaluate((l) => localStorage.setItem('sprintlog:locale', l), lang);
    await page.reload();
    await page.waitForSelector('[data-test=start-panel]');
    const tab = (i) => page.click(`[data-test=main-tabs] [role=tab] >> nth=${i}`);
    await tab(1);
    await page.click('[data-test=open-catalog]');
    await check(`${lang} catalog`);
    await page.click('[data-test=catalog-back]');
    await tab(2);
    for (const row of ['routines', 'planned', 'goals', 'wellness', 'load', 'library']) {
      await page.click(`[data-plan-row=${row}]`);
      await check(`${lang} ${row}`);
      if (row !== 'library') await page.click('[data-test=plan-back]');
    }
    // Plan-Editor: «Tag entfernen» ragte auf Deutsch aus der Karte
    await page.click('[data-test=plan-library] .cyber-outline-btn >> nth=0');
    const days = page.locator('form[role=dialog] .danger-btn.flex-shrink-0');
    if (!await days.count()) await page.click('[data-test=editor-add-day]');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      const gap = await days.first().evaluate((b) => b.parentElement.getBoundingClientRect().right - b.getBoundingClientRect().right);
      if (gap < -0.5) bad.push(`${lang} editor ${width}: remove button ${-gap}px outside`);
    }
    await page.keyboard.press('Escape');
    await tab(3);
    for (const section of ['records', 'history', 'progress', 'body', 'sleep', 'calendar', 'tests', 'overview', 'watch']) {
      await openData(page, section);
      await check(`${lang} ${section}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('look: people who already use the app keep their theme and are asked once; Home works without the picture', async () => {
  const { page, context } = await newPage();
  await register(page, `keep_${Date.now()}`);
  await page.evaluate(() => localStorage.setItem('sprintlog:appearance', JSON.stringify({ theme: 'matchday', scheme: 'dark', v: 2 })));
  await page.reload();
  await page.waitForSelector('text=New look: the gym picture');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'matchday');
  assert.equal(await page.locator('[data-test=page-picture]').count(), 0);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('text=New look: the gym picture').count(), 0, 'asked only once');
  // Bild lässt sich nicht laden: der Rest von «Главная» funktioniert
  await context.close();
  // (ohne Service Worker, sonst käme die Datei aus seinem Vorrat)
  const brokenContext = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  const broken = { context: brokenContext, page: await brokenContext.newPage() };
  broken.page.setDefaultTimeout(8000);
  let refused = 0;
  await broken.context.route(/home-\w+-.*\.webp/, (r) => { refused++; return r.abort(); });
  await register(broken.page, `nosky_${Date.now()}`);
  await broken.page.waitForSelector('[data-test=start-panel]');
  assert.ok(refused > 0, 'the picture was requested and refused');
  await broken.page.click('[data-test=start-empty]');
  await broken.page.waitForSelector('[data-test=picker-search]');
  await broken.context.close();
});

test('match-day periodization: MD phase on the start screen and lighter plan day before the match', async () => {
  const { page, errors } = await newPage();
  const token = await register(page, `md_${Date.now()}`);
  const wd = (n) => (new Date(Date.now() + n * 86400_000).getDay() + 6) % 7;
  const plan = await api('POST', '/api/programs', token, { name: 'Plan', goal: 'Speed', weeks: 6, days: [{ name: 'Power', exercises: [{ exerciseId: 35, sets: 4, repsMin: 5, repsMax: 5, targetRpe: 8 }] }] });
  await api('POST', `/api/programs/${plan.id}/activate`, token);
  await api('PUT', `/api/programs/${plan.id}/schedule`, token, { trainingDays: 1 << wd(0), matchDays: 1 << wd(1) });
  await page.reload();
  await page.waitForSelector('[data-test=today-md]');
  assert.match(await page.textContent('[data-test=today-md]'), /^The day before the match: 40% fewer sets$/);
  assert.doesNotMatch(await page.textContent('[data-test=start-panel]'), /MD[-+]\d/);
  await page.click('[data-test=start-plan]');
  await page.waitForSelector('[data-test=session-md]');
  assert.equal((await page.textContent('[data-test=session-md]')).trim(), 'MD-1');
  // 4 Sätze -> 2 (60 %, gerundet)
  await page.waitForFunction(() => /0\/2 sets/.test(document.body.textContent ?? ''));
  assert.deepEqual(errors, []);
});

/** Wiederholt fn bis ein Ergebnis kommt (Sync läuft im Hintergrund). */
async function waitFor(fn, timeout = 5000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const result = await fn();
    if (result) return result;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 150));
  }
}

test('consent: sign-up needs the health tick, the AI coach asks before sending and can be switched off', async () => {
  const username = `consent_${Date.now()}`;
  const { page, errors, context } = await newPage();
  await page.goto(BASE);
  await page.click('[data-test=to-register]');
  assert.equal(await page.isChecked('[data-test=auth-consent]'), false);
  await page.fill('#auth-user', username);
  await page.fill('#auth-pass', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('text=Please agree first');
  await page.click('[data-legal=privacy]');
  await page.waitForSelector('[data-test=legal] >> text=AI coach (Anthropic)');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=legal]', { state: 'detached' });

  const { token } = await registerWithCodes(page, username, { aiConsent: false });
  assert.equal((await api('GET', '/api/profile/consents', token)).health.version, CONSENT_VERSION);
  assert.equal(await page.locator('[data-test=consent-health]').count(), 0);

  // Erste Frage: erst fragen, bei "Nein" nichts senden
  const sent = [];
  page.on('request', (r) => { if (r.url().includes('/api/ai/ask')) sent.push(r.url()); });
  await page.click('[data-test=coach-ask]');
  await page.click('[data-suggestion=today]');
  await page.click('[data-test=consent-ai-no]');
  await page.waitForSelector('[data-error=ai_consent]');
  assert.equal(sent.length, 0);
  await page.click('[data-test=ai-retry]');
  await page.click('[data-test=consent-ai-yes]');
  await page.waitForSelector('[data-role=assistant] >> text=Mock coach');
  assert.equal(sent.length, 1);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-test=ai-chat]', { state: 'detached' });

  // Widerruf in den Einstellungen
  await openSettings(page, 'account');
  assert.equal(await page.isChecked('[data-test=consent-ai-toggle]'), true);
  await page.uncheck('[data-test=consent-ai-toggle]');
  await page.waitForFunction(() => !document.querySelector('[data-test=consent-ai-toggle]').checked);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await api('GET', '/api/profile/consents', token)).ai, null);
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => window.__cspViolations), []);
  await context.close();
});

test('consent: existing accounts are asked once, legal pages open without login even with the service worker', async () => {
  const username = `oldacc_${Date.now()}`;
  await api('POST', '/api/auth/register', null, { username, password: PASSWORD });
  const { page, errors, context } = await newPage();
  await page.goto(BASE);
  await page.fill('#auth-user', username);
  await page.fill('#auth-pass', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-test=consent-health]');
  // Kein Zwang: Export und Löschen sind ohne Zustimmung erreichbar
  await page.click('[data-test=consent-health-other]');
  await page.waitForSelector('[data-settings-page=data]');
  await page.click('[data-settings-page=account]');
  await page.waitForSelector('[data-test=settings-privacy]');
  await page.waitForSelector('[data-test=delete-account]');
  await page.click('button[aria-label="Close"]');
  await page.click('[data-test=consent-health-yes]');
  await page.waitForSelector('[data-test=consent-health]', { state: 'detached' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('[data-test=start-panel]');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await page.locator('[data-test=consent-health]').count(), 0);

  await page.goto(`${BASE}/legal/privacy.de.html`);
  assert.equal(await page.innerText('h1'), 'Datenschutzerklärung');
  await page.click('footer >> text=Konto löschen');
  assert.equal(await page.innerText('h1'), 'Konto löschen');
  assert.deepEqual(errors, []);
  await context.close();
});
