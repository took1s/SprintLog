// @vitest-environment happy-dom
// Speicher voll: "gespeichert" nur, wenn die Einheit wirklich auf dem Gerät oder beim Server liegt.
// Und "Alles synchronisiert" nur, wenn wirklich nichts mehr aussteht (nicht nur Einheiten).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAppStore } from '@/stores/app';
import { useUiStore } from '@/stores/ui';
import { useRoutinesStore } from '@/stores/routines';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

/** localStorage mit fester Größe (Zeichen), wirft wie der Browser bei Überschreitung. */
function limitedStorage(limit: number) {
  const data = new Map<string, string>();
  const size = () => [...data].reduce((n, [k, v]) => n + k.length + v.length, 0);
  const store = {
    limit,
    getItem: (k: string) => data.get(k) ?? null,
    setItem(k: string, v: string) {
      const old = data.get(k);
      if (size() - (old == null ? 0 : k.length + old.length) + k.length + v.length > store.limit) throw new DOMException('full', 'QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size; },
    size,
    /** Ab jetzt ist kein Platz mehr. */
    fill() { store.limit = size(); },
  };
  vi.stubGlobal('localStorage', store);
  return store;
}
const stored = (key: string) => JSON.parse(localStorage.getItem(`sprintlog:7:${key}`) ?? 'null');

type Post = (body: any, n: number) => Response | Promise<Response>;
/** Server-Attrappe: post beantwortet neue Einheiten, alles andere ist leer. post = null: kein Netz. */
function server(post: Post | null) {
  const s = { post, posts: [] as any[], puts: [] as { url: string; body: any }[], put: (): Response | Promise<Response> => json({}) };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!s.post) return offline();
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (init?.method === 'POST' && url === '/api/workouts') { s.posts.push(body); return s.post(body, s.posts.length); }
    if (init?.method === 'PUT') { s.puts.push({ url, body }); return s.put(); }
    if (url.startsWith('/api/workouts/changes')) return json({ workouts: [], deletedIds: [], nextCursor: null, syncToken: 't' });
    return json([]);
  }));
  return s;
}
const created: Post = () => json({ workoutId: 1, duplicate: false }, 201);

const set = { exerciseId: 1, exerciseName: 'Bench Press', trackingType: 'WeightReps', category: 'Gym', weight: 80, reps: 5, isWarmup: false };
function training() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' } as typeof app.user;
  app.session = { startedAt: new Date().toISOString(), sets: [{ ...set }, { ...set, weight: 85 }], editing: null, meta: null, plan: null } as unknown as typeof app.session;
  app.finishSession();
  return app;
}
const toasts = () => useUiStore().toasts.map((x) => `${x.tone}: ${x.message}`).join('\n');
/** App neu gestartet: frische Stores, gleicher Gerätespeicher. */
function restart() {
  setActivePinia(createPinia());
  return stored('queue') ?? [];
}

beforeEach(() => { setActivePinia(createPinia()); vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Speicher voll beim Abschließen', () => {
  it('ohne Netz: meldet nicht "gespeichert", die Einheit bleibt offen', async () => {
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    mem.fill();
    await app.confirmFinish();
    expect(toasts()).not.toContain('saved offline');
    expect(app.finishModal.open).toBe(true);
    expect(app.finishModal.error).toMatch(/storage is full/i);
    expect(app.session.sets).toHaveLength(2);
    expect(app.queue).toHaveLength(0);
    expect(app.summary).toBeNull();
    // Platz da: der zweite Versuch sichert dieselbe Einheit
    mem.limit = 1e6;
    await app.confirmFinish();
    expect(app.finishModal.open).toBe(false);
    expect(restart()).toMatchObject([{ sets: [{ weight: 80 }, { weight: 85 }] }]);
  });

  it('macht Platz: Kopien vom Server weichen, die Einheit ist nach dem Neustart da', async () => {
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    localStorage.setItem('sprintlog:7:history', JSON.stringify([{ id: 1, notes: 'x'.repeat(5000) }]));
    localStorage.setItem('sprintlog:7:historyToken', '"alt"');
    mem.fill();
    await app.confirmFinish();
    expect(app.finishModal.open).toBe(false);
    // Ohne Verlauf darf auch der Stand des Abgleichs nicht bleiben - sonst käme der Verlauf nie wieder
    expect(stored('historyToken')).toBeNull();
    expect(restart()).toHaveLength(1);
  });

  it('mit Netz: beim Server gespeichert zählt als gespeichert', async () => {
    const mem = limitedStorage(1e6);
    const s = server(created);
    const app = training();
    mem.fill();
    await app.confirmFinish();
    expect(s.posts).toHaveLength(1);
    expect(app.finishModal.open).toBe(false);
    expect(app.session.sets).toHaveLength(0);
  });

  it('langsamer Server: zweimal tippen sendet nur eine Einheit', async () => {
    const mem = limitedStorage(1e6);
    let answer!: (r: Response) => void;
    const s = server(() => new Promise((r) => { answer = r; }));
    const app = training();
    mem.fill();
    const first = app.confirmFinish();
    await settle();
    await app.confirmFinish();
    expect(app.finishModal.open).toBe(true);
    answer(json({ workoutId: 1, duplicate: false }, 201));
    await first;
    expect(s.posts).toHaveLength(1);
    expect(app.finishModal.open).toBe(false);
  });

  it('während des Sendens weitertrainiert: der neue Satz bleibt und landet in derselben Einheit', async () => {
    const mem = limitedStorage(1e6);
    let answer!: (r: Response) => void;
    const s = server((_b, n) => (n === 1 ? new Promise((r) => { answer = r; }) : json({ workoutId: 1, duplicate: true })));
    const app = training();
    mem.fill();
    const first = app.confirmFinish();
    await settle();
    app.finishModal.open = false;
    app.session.sets.push({ ...set, weight: 90 } as (typeof app.session.sets)[number]);
    answer(json({ workoutId: 1, duplicate: false }, 201));
    await first;
    expect(app.session.sets).toHaveLength(3);
    app.finishSession();
    await app.confirmFinish();
    expect(s.posts[1].clientId).toBe(s.posts[0].clientId);
    expect(s.puts).toMatchObject([{ url: '/api/workouts/1', body: { sets: [{}, {}, { weight: 90 }] } }]);
  });

  it('Antwort verloren: der neue Versuch behält die clientId (keine doppelte Einheit)', async () => {
    const mem = limitedStorage(1e6);
    const s = server((_b, n) => (n === 1 ? offline() : json({ workoutId: 1, duplicate: true })));
    const app = training();
    mem.fill();
    await app.confirmFinish();
    expect(app.finishModal.open).toBe(true);
    await app.confirmFinish();
    expect(app.finishModal.open).toBe(false);
    expect(new Set(s.posts.map((p) => p.clientId)).size).toBe(1);
  });

  it('zweiter Versuch nach Mitternacht: das Datum bleibt beim Trainingstag', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 23, 50) });
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    mem.fill();
    await app.confirmFinish();
    vi.setSystemTime(new Date(2026, 11, 27, 0, 10));
    mem.limit = 1e6;
    await app.confirmFinish();
    expect(new Date(stored('queue')[0].date).getDate()).toBe(26);
  });

  it('bearbeitete, noch nicht gesendete Einheit: der alte Stand bleibt in der Warteschlange', async () => {
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    await app.confirmFinish();
    const id = app.queue[0]!.clientId;
    await app.editWorkout(app.allWorkouts[0]!);
    app.session.sets[0]!.note = 'viel länger als vorher';
    app.finishSession();
    mem.fill();
    await app.confirmFinish();
    expect(app.queue).toMatchObject([{ clientId: id }]);
    expect(app.queue[0]!.sets[0]!.note ?? null).toBeNull();
    expect(app.finishModal.open).toBe(true);
  });
});

describe('Speicher voll bei Spiel, Mannschaftstraining und Uhr', () => {
  it('Spiel und Mannschaftstraining: der Dialog bleibt mit Hinweis offen', async () => {
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    app.openMatchModal();
    app.matchModal.rpe = 7;
    app.openTeamModal();
    app.teamModal.rpe = 7;
    mem.fill();
    await app.saveMatch();
    await app.saveTeam();
    expect(app.matchModal).toMatchObject({ open: true, error: expect.stringMatching(/storage is full/i) });
    expect(app.teamModal).toMatchObject({ open: true, error: expect.stringMatching(/storage is full/i) });
    expect(app.queue).toHaveLength(0);
  });

  it('Uhr: meldet den Fehler statt "gespeichert"', async () => {
    const mem = limitedStorage(1e6);
    server(null);
    const app = training();
    mem.fill();
    expect(await app.logWatchSession({ start: new Date().toISOString(), durationSeconds: 1800 }, 6, null)).toBe(false);
    expect(toasts()).toMatch(/storage is full/i);
    expect(toasts()).not.toContain('saved offline');
  });
});

describe('Verlauf passt nicht in den Speicher', () => {
  it('der Stand des Abgleichs wird nur zusammen mit dem Verlauf gemerkt', async () => {
    const mem = limitedStorage(1e6);
    server(created);
    const app = training();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/workouts/changes')
      ? json({ workouts: [{ id: 1, date: '2026-12-01T10:00:00Z', workoutType: 'Gym', sets: [], notes: 'x'.repeat(5000) }], deletedIds: [], nextCursor: null, syncToken: 'neu' })
      : json([]))));
    mem.limit = mem.size() + 500; // Platz für den Token, nicht für den Verlauf
    await app.refreshAll();
    expect(stored('history')).toBeNull();
    expect(stored('historyToken')).toBeNull();
  });
});

describe('"Alles synchronisiert"', () => {
  const draft = { title: 'Dehnen', kind: 'mobility', days: 127, startDate: '2026-01-01', endDate: null, reason: null, steps: [{ name: 'Kniebeuge', dose: null, exerciseId: null }], timesPerDay: 1, times: [] };
  function signedIn() {
    const app = useAppStore();
    app.user = { userId: 7, username: 'tester' } as typeof app.user;
    return app;
  }

  it('nicht gesendete Routine zählt mit, bis der Server sie hat', async () => {
    limitedStorage(1e6);
    const s = server(null);
    const app = signedIn();
    expect(app.unsentCount).toBe(0);
    useRoutinesStore().applyFromCoach(draft as never, null);
    await settle();
    expect(app.pendingCount).toBe(0);
    expect(app.unsentCount).toBe(1);
    app.online = false;
    expect(app.syncState.label).toContain('1');
    // Netz wieder da: "jetzt synchronisieren" sendet auch die Routine
    s.post = created;
    app.syncAll();
    await settle();
    expect(s.puts.some((p) => p.url.startsWith('/api/routines/'))).toBe(true);
    expect(app.unsentCount).toBe(0);
  });

  it('kurz offene Änderungen lassen die Anzeige oben nicht flackern, hängende schon', async () => {
    vi.useFakeTimers();
    limitedStorage(1e6);
    localStorage.setItem('sprintlog:user', JSON.stringify({ userId: 7, username: 'tester' }));
    const s = server(created);
    const app = useAppStore();
    await app.init();
    await vi.advanceTimersByTimeAsync(100);
    expect(app.online).toBe(true);
    let answer!: (r: Response) => void;
    s.put = () => new Promise((r) => { answer = r; }); // Server antwortet langsam
    useRoutinesStore().applyFromCoach(draft as never, null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.syncState.tone).toBe('green');
    await vi.advanceTimersByTimeAsync(5000);
    expect(app.syncState.tone).toBe('orange');
    answer(json({}));
    await vi.advanceTimersByTimeAsync(100);
    expect(app.syncState.tone).toBe('green');
  });

  it('Favorit und Wochenplan ohne Netz zählen mit und werden nachgesendet', async () => {
    limitedStorage(1e6);
    const s = server(null);
    const app = signedIn();
    await app.toggleFavorite({ id: 3, name: 'Squat' } as Parameters<typeof app.toggleFavorite>[0]);
    await app.setSchedule({ id: 4 } as Parameters<typeof app.setSchedule>[0], { trainingDays: 1 } as unknown as Parameters<typeof app.setSchedule>[1]);
    expect(app.unsentCount).toBe(2);
    s.post = created;
    app.syncAll();
    await settle();
    expect(app.unsentCount).toBe(0);
  });
});
