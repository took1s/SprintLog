// @vitest-environment happy-dom
// Abmelden oder abgelaufene Sitzung: nicht Gesendetes bleibt für dieses Konto auf dem Gerät - und nur für dieses Konto.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAppStore } from '@/stores/app';
import { useUiStore } from '@/stores/ui';
import { useRoutinesStore } from '@/stores/routines';
import { usePlannedStore } from '@/stores/planned';
import { useGoalsStore } from '@/stores/goals';
import { useAthleteStore } from '@/stores/athlete';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const stored = (user: number, key: string) => JSON.parse(localStorage.getItem(`sprintlog:${user}:${key}`) ?? 'null');
const put = (user: number, key: string, value: unknown) => localStorage.setItem(`sprintlog:${user}:${key}`, JSON.stringify(value));

const routine = (id: string, pending?: 'put' | 'delete') => ({
  clientId: id, title: id, kind: 'mobility', days: 127, startDate: '2026-01-01', endDate: null, reason: null, source: 'user',
  steps: [{ name: 'Kniebeuge', dose: null, exerciseId: null }], timesPerDay: 1, doneDates: ['2026-11-10'], doneBase: {}, times: [], pain: [], createdAt: '1', updatedAt: '1', pending,
});
const planned = (id: string, pending?: 'put') => ({
  clientId: id, date: '2026-11-13', title: id, category: 'Gym', notes: null, exercises: [], status: 'planned', workoutClientId: null, source: 'user', createdAt: '1', updatedAt: '1', pending,
});
const goal = (exerciseId: number, pending?: 'put') => ({
  exerciseId, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: '1', achievedAt: null, pending,
});
const wellness = (date: string, pending: boolean) => ({ date, sleep: 4, energy: 4, soreness: 2, mood: 4, sleepHours: 8, note: null, pending });
const fitnessTest = (id: string, pending?: 'put') => ({ clientId: id, day: '2026-11-10', test: 'cmj', value: 40, notes: null, updatedAt: '1', pending });
const localExercise = { id: -5, name: 'Eigene', category: 'Gym', muscleGroup: null, trackingType: 'WeightReps' };

/** Je ein gesendeter und ein noch nicht gesendeter Eintrag. */
function seed(user: number) {
  put(user, 'routines', [routine('rt-sent0001'), routine('rt-open0001', 'put')]);
  put(user, 'planned', [planned('pl-sent0001'), planned('pl-open0001', 'put')]);
  put(user, 'goals', [goal(1), goal(2, 'put')]);
  put(user, 'wellness', [wellness('2026-11-12', false), wellness('2026-11-13', true)]);
  put(user, 'exercises', [{ ...localExercise, id: 1, name: 'Bench Press' }, localExercise]);
  put(user, 'athlete', { heightCm: 180, pending: true });
  put(user, 'fitnessTests', [fitnessTest('ft-sent0001'), fitnessTest('ft-open0001', 'put')]);
  put(user, 'protein', [{ clientId: 'pe-sent0001', day: '2026-11-13', grams: 30 }, { clientId: 'pe-open0001', day: '2026-11-13', grams: 20, pending: 'put' }]);
  put(user, 'daily', [{ day: '2026-11-12', weightKg: 80, pending: false }, { day: '2026-11-13', proteinG: 30, pending: true, edited: ['proteinG'] }]);
}

type Handler = (method: string, url: string, body: any) => Response | Promise<Response> | undefined;
/** Server-Attrappe: Anmelden als Nutzer 7 ("anna") oder 8 ("ben"); schreibt alle Änderungen mit. */
function server(custom: Handler = () => undefined) {
  const writes: { method: string; url: string; as: number | null; body: any }[] = [];
  let as: number | null = null;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url === '/api/auth/login') { as = body.username === 'anna' ? 7 : 8; return json({ userId: as, username: body.username }); }
    if (url === '/api/auth/options') return json({ emailEnabled: false });
    if (method !== 'GET' && !url.startsWith('/api/auth/')) writes.push({ method, url, as, body });
    const own = await custom(method, url, body);
    if (own) return own;
    if (url.startsWith('/api/workouts/changes')) return json({ workouts: [], deletedIds: [], nextCursor: null, syncToken: 't' });
    if (method === 'POST' && url === '/api/exercises') return json({ ...localExercise, id: 50 }, 201);
    return method === 'GET' ? json([]) : json({});
  }));
  return writes;
}
async function login(name: 'anna' | 'ben') {
  const app = useAppStore();
  app.authForm = { ...app.authForm, username: name, password: 'secret-password' };
  await app.submitAuth();
}

beforeEach(() => { setActivePinia(createPinia()); localStorage.clear(); vi.restoreAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

function expectOnlyUnsent(user: number) {
  expect(stored(user, 'routines').map((r: any) => r.clientId)).toEqual(['rt-open0001']);
  expect(stored(user, 'planned').map((r: any) => r.clientId)).toEqual(['pl-open0001']);
  expect(stored(user, 'goals').map((r: any) => r.exerciseId)).toEqual([2]);
  expect(stored(user, 'wellness').map((r: any) => r.date)).toEqual(['2026-11-13']);
  expect(stored(user, 'exercises').map((r: any) => r.id)).toEqual([-5]);
  expect(stored(user, 'athlete')).toMatchObject({ heightCm: 180 });
  expect(stored(user, 'fitnessTests').map((r: any) => r.clientId)).toEqual(['ft-open0001']);
  expect(stored(user, 'protein').map((r: any) => r.clientId)).toEqual(['pe-open0001']);
  expect(stored(user, 'daily').map((r: any) => r.day)).toEqual(['2026-11-13']);
}

describe('nicht Gesendetes überlebt das Abmelden', () => {
  it('Sitzung beim Start abgelaufen: bleibt auf dem Gerät und wird nach der Anmeldung gesendet', async () => {
    seed(7);
    localStorage.setItem('sprintlog:user', JSON.stringify({ userId: 7, username: 'anna' }));
    const writes = server((_m, url) => (url === '/api/auth/refresh' ? json({}, 401) : undefined));
    const app = useAppStore();
    await app.init();
    expect(app.user).toBeNull();
    expectOnlyUnsent(7);
    expect(useRoutinesStore().routines).toEqual([]);

    await login('anna');
    await settle();
    const urls = writes.map((w) => w.url);
    for (const url of ['/api/routines/rt-open0001', '/api/planned/pl-open0001', '/api/goals/2', '/api/wellness/2026-11-13', '/api/exercises']) expect(urls).toContain(url);
  });

  it('nach dem Abmelden: Gesendetes ist vom Gerät weg, Ausstehendes bleibt', async () => {
    seed(7);
    server();
    const app = useAppStore();
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    app.clearAuth();
    expectOnlyUnsent(7);
    put(7, 'routines', [routine('rt-sent0001')]);
    put(7, 'athlete', { heightCm: 180, pending: false });
    put(7, 'sport', { value: 'gym', pending: false });
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    app.clearAuth();
    expect(stored(7, 'routines')).toBeNull();
    expect(stored(7, 'athlete')).toBeNull();
    expect(stored(7, 'sport')).toBeNull();
  });

  it('gleich nach der Anmeldung etwas angelegt, während der Server noch lädt: Ausstehendes wird nicht überschrieben', async () => {
    seed(7);
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const writes = server(async (m, url) => { if (m === 'GET' && url === '/api/exercises') await slow; return undefined; });
    const done = login('anna');
    await settle();
    const routines = useRoutinesStore();
    routines.openNew({ title: 'Neu', steps: [{ name: 'Plank', dose: null }] });
    routines.save();
    release();
    await done;
    await settle();
    expect(writes.filter((w) => w.url.startsWith('/api/routines/')).map((w) => w.body.title).sort()).toEqual(['Neu', 'rt-open0001']);
  });

  it('Warnung zählt alles, was noch nicht gesendet ist', async () => {
    seed(7);
    put(7, 'daily', [{ day: '2026-11-13', proteinG: 30, updatedAt: '1', pending: true }, { day: '2026-11-12', proteinG: 30, updatedAt: '1' }]);
    server((m, url) => { if (m !== 'GET' && !url.startsWith('/api/auth/')) throw new TypeError('Failed to fetch'); return undefined; });
    const app = useAppStore();
    await login('anna');
    await settle();
    const leaving = app.logout();
    const ui = useUiStore();
    // Routine, geplante Einheit, Ziel, Befinden, eigene Übung, Profil, Leistungstest, Tageswert, Eiweiß
    expect(ui.dialog.message).toContain('9');
    ui.resolveDialog(false);
    await leaving;
    expect(app.user).not.toBeNull();
  });
});

describe('zwei Konten auf einem Gerät', () => {
  it('das zweite Konto sieht und sendet nichts vom ersten', async () => {
    seed(7);
    const writes = server();
    const app = useAppStore();
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    app.clearAuth();
    await login('ben');
    await settle();
    expect(writes).toEqual([]);
    expect([useRoutinesStore().routines, usePlannedStore().items, useGoalsStore().goals, app.wellness, useAthleteStore().daily]).toEqual([[], [], [], [], []]);
    expect(app.exercises.some((e) => e.id === -5)).toBe(false);
    expectOnlyUnsent(7);
  });

  it('in einem anderen Tab anderes Konto angemeldet: dieser Tab sendet nichts mehr und lädt neu', async () => {
    const writes = server();
    const app = useAppStore();
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    await login('anna');
    await settle();
    void app.init();
    // Anderer Tab: gemeinsamer Speicher, dieser Tab hat noch den alten Nutzer im Speicher
    localStorage.setItem('sprintlog:user', JSON.stringify({ userId: 8, username: 'ben' }));
    writes.length = 0;
    useAthleteStore().setDaily('2026-11-13', { proteinG: 30 });
    await settle();
    expect(writes).toEqual([]);
    expect(stored(7, 'daily')).toMatchObject([{ proteinG: 30, pending: true }]);
    window.dispatchEvent(new StorageEvent('storage', { key: 'sprintlog:user' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('Kontowechsel mitten im Senden: der Rest geht nicht an das neue Konto', async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    let hang = true;
    const writes = server(async (m) => { if (m !== 'GET' && hang) await slow; return undefined; });
    const app = useAppStore();
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    useRoutinesStore().routines = [routine('rt-open0001', 'put'), routine('rt-open0002', 'put')] as any;
    useGoalsStore().goals = [goal(2, 'put'), goal(3, 'put')] as any;
    app.wellness = [wellness('2026-11-12', true), wellness('2026-11-13', true)] as any;
    const athlete = useAthleteStore();
    athlete.daily = [{ day: '2026-11-12', proteinG: 1, updatedAt: '1', pending: true }, { day: '2026-11-13', proteinG: 1, updatedAt: '1', pending: true }];
    put(7, 'favoritesPending', { 1: 'add', 2: 'add' });
    const sending = [useRoutinesStore().pushPending(), useGoalsStore().pushPending(), athlete.pushPending(), app.loadWellness ? app.saveCheckIn() : null];
    await settle();
    const before = writes.length;
    expect(before).toBeGreaterThan(0);
    hang = false;
    app.clearAuth();
    const signIn = login('ben');
    await settle();
    release();
    await Promise.allSettled([...sending, signIn]);
    await settle();
    expect(writes.slice(before)).toEqual([]);
    expect(app.user?.userId).toBe(8);
  });

  it('verspätete Antwort für das alte Konto landet nicht beim neuen', async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    let first = true;
    server(async (m, url) => {
      if (m === 'GET' && url === '/api/routines' && first) { first = false; await slow; return json([routine('rt-anna0001')]); }
      return undefined;
    });
    const app = useAppStore();
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    const load = useRoutinesStore().load();
    await settle();
    app.clearAuth();
    const signIn = login('ben');
    await settle();
    release();
    await Promise.allSettled([load, signIn]);
    await settle();
    expect(useRoutinesStore().routines).toEqual([]);
    expect(stored(8, 'routines') ?? []).toEqual([]);
  });

  it('verspätetes 401 des alten Kontos meldet das neue nicht ab', async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    let first = true;
    server(async (m, url) => {
      if (m === 'GET' && url === '/api/routines' && first) { first = false; await slow; return json({}, 401); }
      return url === '/api/auth/refresh' ? json({}, 401) : undefined;
    });
    const app = useAppStore();
    app.user = { userId: 7, username: 'anna' } as typeof app.user;
    const load = useRoutinesStore().load();
    await settle();
    app.clearAuth();
    await login('ben');
    release();
    await load;
    await settle();
    expect(app.user?.userId).toBe(8);
  });
});
