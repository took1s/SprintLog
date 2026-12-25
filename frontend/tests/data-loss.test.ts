// @vitest-environment happy-dom
// Regressionstests Datenverlust (BACKLOG Punkt 1): langsames Laden, zwei Geräte, Mitternacht, Rückkehr in die App.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import type { Api } from '@/lib/api';
import { createClientSync, type ClientSynced } from '@/lib/clientSync';
import { doneCount, painOn, type Routine } from '@/lib/routines';
import { localDay } from '@/lib/wellness';
import { useAppStore } from '@/stores/app';
import { useRoutinesStore } from '@/stores/routines';
import { usePlannedStore } from '@/stores/planned';
import { useGoalsStore } from '@/stores/goals';
import { useAthleteStore } from '@/stores/athlete';
import RoutinePlayer from '@/components/RoutinePlayer.vue';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const tick = () => new Promise((r) => setTimeout(r, 0));
const ID = 'rt-test0001';
const routine = (over: Partial<Routine> = {}): Routine => ({
  clientId: ID, title: 'Dehnen', kind: 'mobility', days: 127, startDate: '2026-01-01', endDate: null, reason: null, source: 'user',
  steps: [{ name: 'Kniebeuge', dose: '1 x 10', exerciseId: null }], timesPerDay: 3, doneDates: [], times: [], pain: [], createdAt: '1', updatedAt: '1', ...over,
});
function signedIn() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' } as typeof app.user;
  return app;
}
/** Alle PUTs mitschreiben; answer liefert je nach Aufruf Erfolg oder Netzfehler. */
function recordPuts(answer: (url: string, n: number) => Response | Promise<Response> = () => json({})) {
  const puts: { url: string; body: any }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return json([]);
    puts.push({ url, body: JSON.parse(String(init.body)) });
    return answer(url, puts.length);
  }));
  return puts;
}

beforeEach(() => { setActivePinia(createPinia()); localStorage.clear(); vi.restoreAllMocks(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('1a: Änderung während eines langsamen GET', () => {
  interface Item extends ClientSynced { title: string }
  function setup(initial: Item[], put: () => Promise<unknown> = async () => ({})) {
    let items = initial;
    const gets: ((v: Item[]) => void)[] = [];
    const api = { get: vi.fn(() => new Promise<Item[]>((r) => { gets.push(r); })), put: vi.fn(put), del: vi.fn(async () => null) } as unknown as Api;
    const sync = createClientSync<Item>({
      path: '/api/x', items: () => items, setItems: (l) => { items = l; }, persist: () => {}, api: () => api,
      body: ({ title }) => ({ title }), onRejected: () => {},
    });
    return { sync, gets, get items() { return items; }, set items(v: Item[]) { items = v; } };
  }
  const old: Item = { clientId: 'rt-a', title: 'alt', updatedAt: '1' };

  it('geändert und schon gesendet: der veraltete Server-Stand überschreibt sie nicht', async () => {
    const s = setup([old]);
    const pull = s.sync.pull();
    await tick();
    s.items = [{ ...old, title: 'neu', updatedAt: '2', pending: 'put' }];
    await s.sync.push();
    s.gets[0]!([old]);
    await pull;
    expect(s.items).toMatchObject([{ title: 'neu', updatedAt: '2' }]);
    // Beim nächsten Laden gilt wieder der Server
    const again = s.sync.pull();
    await tick();
    s.gets[1]!([{ ...old, title: 'vom anderen Gerät', updatedAt: '3' }]);
    await again;
    expect(s.items[0]!.title).toBe('vom anderen Gerät');
  });

  it('neu angelegt und gesendet: verschwindet nicht; gelöscht und gesendet: kommt nicht zurück', async () => {
    const s = setup([old]);
    const pull = s.sync.pull();
    await tick();
    s.items = [{ ...old, pending: 'delete' }, { clientId: 'rt-b', title: 'neu', updatedAt: '2', pending: 'put' }];
    await s.sync.push();
    s.gets[0]!([old]);
    await pull;
    expect(s.items.map((x) => x.clientId)).toEqual(['rt-b']);
  });
});

/** Check-in ausfüllen: gespeichert wird erst, wenn alle vier Fragen beantwortet sind. */
const checkInWith = (app: ReturnType<typeof useAppStore>, sleep: number) => {
  app.openCheckIn();
  for (const f of ['energy', 'soreness', 'mood'] as const) app.setWellnessValue(f, 3);
  app.setWellnessValue('sleep', sleep);
};

describe('1a: langsames GET in Tageswerten, Zielen und Befinden', () => {
  const goal = (over = {}) => ({ exerciseId: 1, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: '1', achievedAt: null, ...over });
  /** GET auf `path` hängt, bis er mit dem alten Stand beantwortet wird; alles andere antwortet sofort. */
  function slowGet(path: string, old: unknown) {
    let release!: () => void;
    let gets = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET' && url.startsWith(path) && gets++ === 0) return new Promise((r) => { release = () => r(json(old)); });
      return Promise.resolve(json(init?.method === 'PUT' ? {} : []));
    }));
    return () => release();
  }
  const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

  it('Eiweiß während des Ladens eingetragen und gesendet: bleibt stehen', async () => {
    const release = slowGet('/api/daily', [{ day: '2026-11-13', proteinG: 20 }]);
    signedIn();
    const s = useAthleteStore();
    const load = s.load();
    await settle();
    s.setDaily('2026-11-13', { proteinG: 50 });
    await settle();
    release();
    await load;
    expect(s.daily).toMatchObject([{ day: '2026-11-13', proteinG: 50 }]);
    expect(JSON.parse(localStorage.getItem('sprintlog:7:daily')!)).toMatchObject([{ proteinG: 50 }]);
  });

  it('Ziel während des Ladens geändert bzw. gelöscht: der alte Stand kommt nicht zurück', async () => {
    const release = slowGet('/api/goals', [goal(), goal({ exerciseId: 2 })]);
    signedIn();
    const s = useGoalsStore();
    const load = s.load();
    await settle();
    s.goals = [goal({ targetWeight: 120, updatedAt: '2', pending: 'put' }), goal({ exerciseId: 2, pending: 'delete' })] as any;
    await s.pushPending();
    release();
    await load;
    expect(s.goals.map((g) => [g.exerciseId, g.targetWeight])).toEqual([[1, 120]]);
  });

  it('Befinden während des Ladens eingetragen und gesendet: bleibt stehen', async () => {
    const release = slowGet('/api/wellness', []);
    const app = signedIn();
    const load = app.loadWellness();
    await settle();
    checkInWith(app, 5);
    await app.saveCheckIn();
    release();
    await load;
    expect(app.todayWellness?.sleep).toBe(5);
  });
});

describe('1b: Haken von zwei Geräten', () => {
  const store = (r: Routine) => { signedIn(); const s = useRoutinesStore(); s.routines = [r]; return s; };
  const y = '2026-11-10';

  it('sendet nur die Tage, die auf diesem Gerät geändert wurden', async () => {
    const puts = recordPuts();
    const s = store(routine({ doneDates: ['2026-11-01', y] }));
    s.setCount(ID, 2, '2026-11-11');
    await tick(); await tick();
    expect(puts[0]!.body.doneChanges).toEqual([{ day: '2026-11-11', from: 0, to: 2 }]);
    s.setCount(ID, 0, y);
    await tick(); await tick();
    expect(puts[1]!.body.doneChanges).toEqual([{ day: y, from: 1, to: 0 }]);
  });

  it('reines Bearbeiten der Texte meldet keine Haken als geändert', async () => {
    const puts = recordPuts();
    const s = store(routine({ doneDates: [y] }));
    s.openEdit(ID); s.editor.draft.title = 'Neu'; s.save();
    await tick(); await tick();
    expect(puts[0]!.body).toMatchObject({ title: 'Neu', doneChanges: [] });
  });

  it('Antwort verloren, dann Haken gelöst: das Lösen wird trotzdem gesendet', async () => {
    const puts = recordPuts((_u, n) => { if (n === 1) throw new TypeError('Failed to fetch'); return json({}); });
    const s = store(routine());
    s.setCount(ID, 1, y);
    await tick(); await tick();
    s.setCount(ID, 0, y);
    await tick(); await tick();
    expect(puts.at(-1)!.body.doneChanges).toEqual([{ day: y, from: 0, to: 0 }]);
  });

  it('offline gesetzt und wieder gelöst: keine Änderung - der Haken des anderen Geräts bleibt', async () => {
    const s = store(routine());
    const puts = recordPuts();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    s.setCount(ID, 1, y);
    await tick(); await tick();
    s.setCount(ID, 0, y);
    await tick(); await tick();
    expect(puts).toEqual([]);
    onLine.mockReturnValue(true);
    await s.pushPending();
    expect(puts[0]!.body.doneChanges).toEqual([]);
  });

  it('Haken während des Sendens gelöst: zweites Senden geht vom gesendeten Stand aus', async () => {
    let release!: () => void;
    const puts = recordPuts((_u, n) => (n === 1 ? new Promise((r) => { release = () => r(json({})); }) : json({})));
    const s = store(routine());
    s.setCount(ID, 1, y);
    await tick();
    s.setCount(ID, 0, y);
    release();
    await tick(); await tick(); await tick();
    expect(puts[1]!.body.doneChanges).toEqual([{ day: y, from: 1, to: 0 }]);
  });

  it('offline gesetzte Haken aus der vorigen App-Version gehen beim Update nicht verloren', async () => {
    const puts = recordPuts();
    signedIn();
    localStorage.setItem('sprintlog:7:routines', JSON.stringify([routine({ doneDates: [y, y], pending: 'put' })]));
    await useRoutinesStore().load();
    expect(puts[0]!.body.doneChanges).toEqual([{ day: y, from: 0, to: 2 }]);
  });
});

describe('Schmerzwerte von zwei Geräten', () => {
  const store = (r: Routine) => { signedIn(); const s = useRoutinesStore(); s.routines = [r]; return s; };
  const [y, d] = ['2026-11-10', '2026-11-11'];
  const rehab = (over: Partial<Routine> = {}) => routine({ kind: 'rehab', pain: [{ day: y, level: 4 }], ...over });

  it('ein Haken meldet keine Schmerzwerte, ein neuer Wert nur seinen Tag', async () => {
    const puts = recordPuts();
    const s = store(rehab());
    s.setCount(ID, 1, d);
    await tick(); await tick();
    expect(puts[0]!.body.painChanges).toEqual([]);
    s.setPain(ID, 2, d);
    await tick(); await tick();
    expect(puts[1]!.body.painChanges).toEqual([{ day: d, level: 2 }]);
    s.setPain(ID, null, y);
    await tick(); await tick();
    expect(puts[2]!.body.painChanges).toEqual([{ day: y, level: null }]);
  });

  it('Wert während des Sendens geändert: nur der neue Wert bleibt offen', async () => {
    let release!: () => void;
    const puts = recordPuts((_u, n) => (n === 1 ? new Promise((r) => { release = () => r(json({})); }) : json({})));
    const s = store(rehab({ pain: [] }));
    s.setPain(ID, 5, y);
    await tick();
    s.setPain(ID, 3, y);
    release();
    await vi.waitFor(() => expect(puts).toHaveLength(2)); // feste Anzahl Ticks reichte auf langsamen CI-Rechnern nicht immer
    await tick(); await tick(); // Antwort verarbeiten
    expect(puts[1]!.body.painChanges).toEqual([{ day: y, level: 3 }]);
    s.setCount(ID, 1, d);
    await vi.waitFor(() => expect(puts).toHaveLength(3));
    expect(puts[2]!.body.painChanges).toEqual([]);
  });

  it('offline eingetragene Werte aus der vorigen App-Version gehen beim Update nicht verloren', async () => {
    const puts = recordPuts();
    signedIn();
    localStorage.setItem('sprintlog:7:routines', JSON.stringify([rehab({ doneBase: {}, pending: 'put' })]));
    await useRoutinesStore().load();
    expect(puts[0]!.body.painChanges).toEqual([{ day: y, level: 4 }]);
  });
});

describe('Routine-Texte von zwei Geräten', () => {
  const store = (r: Routine) => { signedIn(); const s = useRoutinesStore(); s.routines = [r]; return s; };
  const settle = async () => { for (let i = 0; i < 4; i++) await tick(); };

  it('Haken und Schmerz melden die Texte als unverändert, Bearbeiten und Neuanlegen als geändert', async () => {
    const puts = recordPuts();
    const s = store(routine({ kind: 'rehab' }));
    s.setCount(ID, 1, '2026-11-10');
    await settle();
    s.setPain(ID, 3, '2026-11-10');
    await settle();
    s.openEdit(ID); s.editor.draft.title = 'Neu'; s.save();
    await settle();
    s.setCount(ID, 2, '2026-11-10');
    await settle();
    expect(puts.map((p) => p.body.contentChanged)).toEqual([false, false, true, false]);
    s.openNew({ title: 'Zweite', steps: [{ name: 'Plank', dose: null }] }); s.save();
    await settle();
    expect(puts.at(-1)!.body).toMatchObject({ title: 'Zweite', contentChanged: true });
  });

  it('offline bearbeitet und danach abgehakt: die Texte gehen trotzdem mit', async () => {
    const s = store(routine());
    const puts = recordPuts();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    s.openEdit(ID); s.editor.draft.title = 'Neu'; s.save();
    s.setCount(ID, 1, '2026-11-10');
    onLine.mockReturnValue(true);
    await s.pushPending();
    expect(puts).toHaveLength(1);
    expect(puts[0]!.body).toMatchObject({ title: 'Neu', contentChanged: true });
  });

  it('während des Sendens abgehakt: zweites Senden meldet keine Texte; noch einmal bearbeitet: schon', async () => {
    const release: (() => void)[] = [];
    const puts = recordPuts(() => new Promise((r) => { release.push(() => r(json({}))); }));
    const s = store(routine());
    s.openEdit(ID); s.editor.draft.title = 'Neu'; s.save();
    await tick();
    s.setCount(ID, 1, '2026-11-10');
    release[0]!();
    await settle();
    expect(puts[1]!.body.contentChanged).toBe(false);
    s.openEdit(ID); s.editor.draft.title = 'Neuer'; s.save();
    release[1]!();
    await settle();
    expect(puts[2]!.body).toMatchObject({ title: 'Neuer', contentChanged: true });
    release[2]!();
  });

  it('ausstehende Änderung aus der vorigen App-Version: Texte vorsichtshalber mitsenden', async () => {
    const puts = recordPuts();
    signedIn();
    localStorage.setItem('sprintlog:7:routines', JSON.stringify([routine({ doneBase: {}, pending: 'put' })]));
    await useRoutinesStore().load();
    expect(puts[0]!.body.contentChanged).toBe(true);
  });
});

describe('1c: Durchgang über Mitternacht', () => {
  it('zählt für den Tag, an dem er begonnen wurde - auch der Schmerzwert', async () => {
    vi.useFakeTimers();
    const start = new Date(2026, 10, 12, 23, 58);
    vi.setSystemTime(start);
    recordPuts();
    const app = signedIn();
    app.clock = Date.now();
    const s = useRoutinesStore();
    const [yesterday, today] = [localDay(start), '2026-11-13'];
    s.routines = [routine({ kind: 'rehab', doneDates: [yesterday, yesterday] })];
    s.openPlayer(ID);
    const w = mount(RoutinePlayer);
    await w.vm.$nextTick();
    vi.setSystemTime(new Date(2026, 10, 13, 0, 4));
    app.clock = Date.now();
    await w.get('[data-test=player-done-step]').trigger('click');
    expect(s.today).toBe(today);
    expect(doneCount(s.byId(ID)!, yesterday)).toBe(3);
    expect(doneCount(s.byId(ID)!, today)).toBe(0);
    await w.get('[data-test=player-finished]').findAll('button')[4]!.trigger('click');
    expect(painOn(s.byId(ID)!, yesterday)).not.toBeNull();
    expect(painOn(s.byId(ID)!, today)).toBeNull();
    w.unmount();
  });
});

describe('Tageswerte von zwei Geräten', () => {
  const DAY = '2026-11-13';
  const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

  it('meldet nur die hier geänderten Werte', async () => {
    const puts = recordPuts();
    signedIn();
    const s = useAthleteStore();
    s.daily = [{ day: DAY, weightKg: 80, proteinG: 20 }];
    s.setDaily(DAY, { proteinG: 50 });
    await settle();
    s.setDaily(DAY, { weightKg: 80 }); // gleicher Wert, aber bewusst eingetragen
    await settle();
    expect(puts.map((p) => p.body.changed)).toEqual([['proteinG'], ['weightKg']]);
    expect(s.daily[0]!.pending).toBe(false);
  });

  it('offline nacheinander geändert: alle Änderungen gehen mit, auch nach Neustart', async () => {
    const app = signedIn();
    recordPuts(() => Promise.reject(new TypeError('offline')));
    const s = useAthleteStore();
    s.daily = [{ day: DAY, weightKg: 80, sleepMinutes: 400 }];
    s.setDaily(DAY, { proteinG: 30 });
    s.setDaily(DAY, { weightKg: 81 });
    await settle();
    const puts = recordPuts();
    s.daily = [];
    s.hydrate();
    await s.pushPending();
    expect(app.user).not.toBeNull();
    expect(puts.at(-1)!.body).toMatchObject({ proteinG: 30, weightKg: 81, changed: ['proteinG', 'weightKg'] });
  });

  it('während des Sendens geändert: danach geht nur noch das Neue mit', async () => {
    let release!: () => void;
    const puts = recordPuts((_url, n) => (n === 1 ? new Promise<Response>((r) => { release = () => r(json({})); }) : json({})));
    signedIn();
    const s = useAthleteStore();
    s.setDaily(DAY, { proteinG: 30 });
    await settle();
    s.setDaily(DAY, { weightKg: 81 });
    release();
    await settle();
    expect(puts.map((p) => p.body.changed)).toEqual([['proteinG'], ['weightKg']]);
    expect(s.daily[0]!.pending).toBe(false);
  });

  it('ausstehender Tag aus der vorigen App-Version: leere Felder löschen nichts', async () => {
    const puts = recordPuts();
    signedIn();
    const s = useAthleteStore();
    s.daily = [{ day: DAY, proteinG: 30, weightKg: null, updatedAt: '1', pending: true }];
    await s.pushPending();
    expect(puts[0]!.body.changed).toEqual(['proteinG']);
  });
});

describe('Durchgang vor Mitternacht geschlossen, danach wieder geöffnet', () => {
  const [yesterday, today] = ['2026-11-12', '2026-11-13'];
  const at = (day: number, h: number, m: number) => { vi.setSystemTime(new Date(2026, 10, day, h, m)); useAppStore().clock = Date.now(); };
  const two = [{ name: 'A', dose: '1 x 10', exerciseId: null }, { name: 'B', dose: '1 x 10', exerciseId: null }];
  /** 23:50 ersten Schritt erledigen und schließen. */
  async function startedYesterday() {
    vi.useFakeTimers();
    recordPuts();
    signedIn();
    at(12, 23, 50);
    const s = useRoutinesStore();
    s.routines = [routine({ steps: two, doneDates: [yesterday] })];
    s.openPlayer(ID);
    const w = mount(RoutinePlayer);
    await w.vm.$nextTick();
    await w.get('[data-test=player-done-step]').trigger('click');
    await w.get('[data-test=player-close]').trigger('click');
    return { s, w };
  }
  const finish = async (w: Awaited<ReturnType<typeof startedYesterday>>['w']) => {
    for (let i = 0; i < 9 && !w.find('[data-test=player-finished]').exists(); i++) await w.get(w.find('[data-test=player-done-step]').exists() ? '[data-test=player-done-step]' : '[data-test=player-skip]').trigger('click');
  };

  it('geht an derselben Stelle weiter und zählt für gestern', async () => {
    const { s, w } = await startedYesterday();
    at(13, 0, 20);
    expect(s.progressFor(ID)).toMatchObject({ day: yesterday, round: 2 });
    s.openPlayer(ID);
    await w.vm.$nextTick();
    expect(w.get('[data-test=player-step]').text()).toBe('B');
    expect(w.get('[data-test=player-resumed]').text()).toContain('yesterday');
    await finish(w);
    expect([doneCount(s.byId(ID)!, yesterday), doneCount(s.byId(ID)!, today)]).toEqual([2, 0]);
    expect(w.get('[data-test=player-finished]').text()).toContain('2 of 3 yesterday');
    expect(w.find('[data-test=player-next-round]').exists()).toBe(false); // "Weiter: Durchgang 1" (von heute) würde verwirren
    expect(s.progressFor(ID)).toBeNull();
    w.unmount();
  });

  it('"Von vorn" nach Mitternacht beginnt einen neuen Durchgang für heute', async () => {
    const { s, w } = await startedYesterday();
    at(13, 0, 20);
    s.openPlayer(ID);
    await w.vm.$nextTick();
    await w.get('[data-test=player-restart]').trigger('click');
    await finish(w);
    expect([doneCount(s.byId(ID)!, yesterday), doneCount(s.byId(ID)!, today)]).toEqual([1, 1]);
    w.unmount();
  });

  it('am nächsten Morgen beginnt der Durchgang für heute von vorn', async () => {
    const { s, w } = await startedYesterday();
    at(13, 7, 30);
    expect(s.progressFor(ID)).toBeNull();
    s.openPlayer(ID);
    await w.vm.$nextTick();
    expect(w.get('[data-test=player-step]').text()).toBe('A');
    await finish(w);
    expect([doneCount(s.byId(ID)!, yesterday), doneCount(s.byId(ID)!, today)]).toEqual([1, 1]);
    w.unmount();
  });
});

describe('1d: Rückkehr in die App', () => {
  const feeling = (date: string) => ({ date, sleep: 4, energy: 4, soreness: 2, mood: 4, sleepHours: 8, note: null, pending: true });

  it('Befinden wird bei der Rückkehr gesendet, auch bei zwei Ereignissen nur einmal', async () => {
    const puts = recordPuts();
    const app = signedIn();
    await app.init();
    app.user = { userId: 7, username: 'tester' } as typeof app.user;
    puts.length = 0;
    app.wellness = [feeling('2026-11-13')];
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    for (let i = 0; i < 5; i++) await tick();
    expect(puts.map((p) => p.url)).toEqual(['/api/wellness/2026-11-13']);
    expect(app.wellness[0]!.pending).toBeFalsy();
  });

  it.each([503, 500, 429, 0])('Befinden, Server antwortet %i: bleibt ausstehend, kein Fehler, nächster Versuch sendet es', async (status) => {
    let ok = false;
    const puts = recordPuts(() => { if (ok) return json({}); if (!status) throw new TypeError('Failed to fetch'); return json({ title: 'x' }, status); });
    const app = signedIn();
    app.wellness = [feeling('2026-11-13'), feeling('2026-11-12')];
    await app.pushPendingWellness();
    expect(app.wellness.map((w) => w.pending)).toEqual([true, true]);
    ok = true;
    puts.length = 0;
    await app.pushPendingWellness();
    expect(puts).toHaveLength(2);
    expect(app.wellness.some((w) => w.pending)).toBe(false);
  });

  it('ein abgelehnter Tag hält die übrigen nicht auf', async () => {
    const puts = recordPuts((url) => (url.endsWith('2026-11-13') ? json({ title: 'Ungültig' }, 400) : json({})));
    const app = signedIn();
    app.wellness = [feeling('2026-11-13'), feeling('2026-11-12')];
    await app.pushPendingWellness();
    expect(puts).toHaveLength(2);
    expect(app.wellness.some((w) => w.pending)).toBe(false);
  });

  it('Befinden während des Sendens geändert: der neue Wert wird danach gesendet', async () => {
    let release!: () => void;
    const puts = recordPuts((_u, n) => (n === 1 ? new Promise((r) => { release = () => r(json({})); }) : json({})));
    const app = signedIn();
    checkInWith(app, 2);
    const first = app.saveCheckIn();
    await tick();
    checkInWith(app, 5);
    const second = app.saveCheckIn();
    await tick();
    release();
    await first; await second;
    expect(puts.map((p) => p.body.sleep)).toEqual([2, 5]);
    expect(app.todayWellness).toMatchObject({ sleep: 5, pending: false });
  });

  it('sendet ausstehende Routinen, Zusatz-Einheiten, Ziele, Tests und Tageswerte', async () => {
    const puts = recordPuts();
    const app = signedIn();
    await app.init();
    app.user = { userId: 7, username: 'tester' } as typeof app.user;
    puts.length = 0;
    useRoutinesStore().routines = [routine({ pending: 'put' })];
    usePlannedStore().items = [{ clientId: 'pl-test0001', date: '2026-11-13', title: 'Extra', category: 'Gym', notes: null, exercises: [], status: 'planned', workoutClientId: null, source: 'user', createdAt: '1', updatedAt: '1', pending: 'put' }] as any;
    useGoalsStore().goals = [{ exerciseId: 1, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: '1', achievedAt: null, pending: 'put' }] as any;
    const athlete = useAthleteStore();
    athlete.tests = [{ clientId: 'ft-test0001', day: '2026-11-13', test: 'cmj', value: 40, notes: null, updatedAt: '1', pending: 'put' }] as any;
    athlete.daily = [{ day: '2026-11-13', proteinG: 30, updatedAt: '1', pending: true }];
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    for (let i = 0; i < 5; i++) await tick();
    expect(puts.map((p) => p.url).sort()).toEqual([
      '/api/daily/2026-11-13', '/api/fitness-tests/ft-test0001', '/api/goals/1', '/api/planned/pl-test0001', `/api/routines/${ID}`]);
    expect(useRoutinesStore().routines[0]!.pending).toBeUndefined();
  });

  it.each([503, 500, 429])('Server antwortet %i (z. B. wacht gerade auf): nichts wird verworfen, der nächste Versuch sendet es', async (status) => {
    let ok = false;
    const puts = recordPuts(() => (ok ? json({}) : json({ title: 'x' }, status)));
    signedIn();
    const [r, g, a] = [useRoutinesStore(), useGoalsStore(), useAthleteStore()];
    r.routines = [routine({ doneDates: ['2026-11-10'], doneBase: { '2026-11-10': 0 }, pending: 'put' })];
    g.goals = [{ exerciseId: 1, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: '1', achievedAt: null, pending: 'put' }] as any;
    a.daily = [{ day: '2026-11-13', proteinG: 30, updatedAt: '1', pending: true }];
    const all = () => Promise.all([r.pushPending(), g.pushPending(), a.pushPending()]);
    await all();
    expect([r.routines[0]?.pending, g.goals[0]?.pending, a.daily[0]?.pending]).toEqual(['put', 'put', true]);
    ok = true;
    puts.length = 0;
    useAppStore().user = { userId: 7, username: 'tester' } as any;
    await all();
    expect(puts).toHaveLength(3);
    expect([r.routines[0]?.pending, g.goals[0]?.pending, a.daily[0]?.pending]).toEqual([undefined, undefined, false]);
  });

  it('Ziel erreicht, während es gerade gesendet wird: der Erfolg bleibt ausstehend und wird nachgesendet', async () => {
    let release!: () => void;
    const puts = recordPuts((_u, n) => (n === 1 ? new Promise((r) => { release = () => r(json({})); }) : json({})));
    signedIn();
    const goals = useGoalsStore();
    goals.goals = [{ exerciseId: 1, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: '1', achievedAt: null, pending: 'put' }] as any;
    const first = goals.pushPending();
    await tick();
    const second = goals.checkAchieved({ exerciseId: 1, weight: 100, reps: 1 } as any);
    await tick();
    release();
    await first; await second;
    expect(puts).toHaveLength(2);
    expect(puts[1]!.body.achievedAt).toBeTruthy();
    expect(goals.goals[0]!.pending).toBeUndefined();
  });
});
