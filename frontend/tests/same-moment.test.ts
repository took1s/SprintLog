// @vitest-environment happy-dom
// Zwei Änderungen im selben Moment (gleiche Millisekunde): Die zweite, während die erste unterwegs ist, darf nicht als gesendet gelten.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextStamp } from '@/lib/clientSync';
import { useAppStore } from '@/stores/app';
import { useAiStore } from '@/stores/ai';
import { useAthleteStore } from '@/stores/athlete';
import { useGoalsStore } from '@/stores/goals';
import { usePlannedStore } from '@/stores/planned';
import { useRoutinesStore } from '@/stores/routines';

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const DAY = '2026-12-24';

/** Das erste PUT wartet auf release(), alle weiteren antworten sofort (oder scheitern: fail). */
function slowFirstPut(answer: (body: any) => unknown = () => ({})) {
  const s = { puts: [] as { url: string; body: any }[], release: () => {}, fail: false };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return json([]);
    const body = JSON.parse(String(init.body));
    s.puts.push({ url, body });
    if (s.puts.length === 1) return new Promise<Response>((r) => { s.release = () => r(json(answer(body))); });
    if (s.fail) throw new TypeError('Failed to fetch');
    return json(answer(body));
  }));
  return s;
}

beforeEach(() => {
  // Die Uhr steht: jede Änderung trägt dieselbe Uhrzeit
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 25, 12) });
  setActivePinia(createPinia());
  localStorage.clear();
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' } as typeof app.user;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('nextStamp steigt immer, auch wenn die Uhr steht oder zurückgestellt wird', () => {
  const a = nextStamp();
  const b = nextStamp();
  vi.setSystemTime(new Date(2026, 11, 25, 11));
  const c = nextStamp();
  expect(a < b && b < c).toBe(true);
});

describe('zweite Änderung während des Sendens wird nachgesendet', () => {
  it('Routine: Haken gesetzt und gleich wieder gelöst', async () => {
    const s = slowFirstPut();
    const store = useRoutinesStore();
    store.routines = [{ clientId: 'rt-test0001', title: 'Dehnen', kind: 'mobility', days: 127, startDate: '2026-01-01', endDate: null, reason: null, source: 'user', steps: [], timesPerDay: 1, doneDates: [], times: [], pain: [], createdAt: '1', updatedAt: '1' }];
    store.setCount('rt-test0001', 1, DAY);
    await settle();
    store.setCount('rt-test0001', 0, DAY);
    s.release();
    await settle();
    expect(s.puts.map((p) => p.body.doneDates)).toEqual([[DAY], []]);
    expect(store.routines[0]!.pending).toBeUndefined();
  });

  it('geplante Einheit: verschoben und gleich erledigt', async () => {
    const s = slowFirstPut();
    const store = usePlannedStore();
    store.items = [{ clientId: 'pl-test0001', date: DAY, title: 'Beine', category: 'Gym', notes: null, exercises: [], status: 'planned', workoutClientId: null, source: 'user', createdAt: '1', updatedAt: '1' }];
    store.setStatus('pl-test0001', 'skipped');
    await settle();
    store.setStatus('pl-test0001', 'done', 'w-1');
    s.release();
    await settle();
    expect(s.puts.map((p) => p.body.status)).toEqual(['skipped', 'done']);
  });

  it('Eiweiß: Menge gleich noch einmal korrigiert', async () => {
    const s = slowFirstPut();
    const store = useAthleteStore();
    const id = store.addProtein(20, DAY)!;
    await settle();
    store.updateProtein(id, 35);
    s.release();
    await settle();
    expect(s.puts.map((p) => p.body.grams)).toEqual([20, 35]);
  });

  it('Test: Ergebnis gleich noch einmal korrigiert', async () => {
    const s = slowFirstPut();
    const store = useAthleteStore();
    store.saveResults(DAY, { cmj: 40 });
    await settle();
    store.saveResults(DAY, { cmj: 42 });
    s.release();
    await settle();
    expect(s.puts.map((p) => p.body.value)).toEqual([40, 42]);
  });

  it('Gewicht: gleich noch einmal korrigiert', async () => {
    const s = slowFirstPut();
    const store = useAthleteStore();
    store.setDaily(DAY, { weightKg: 76 });
    await settle();
    store.setDaily(DAY, { weightKg: 77 });
    s.release();
    await settle();
    await store.pushPending();
    expect(s.puts.map((p) => p.body.weightKg)).toEqual([76, 77]);
  });

  it('Ziel: während des Sendens erreicht', async () => {
    const s = slowFirstPut();
    const store = useGoalsStore();
    store.goals = [{ exerciseId: 1, targetWeight: 100, targetReps: 1, increment: 2.5, startE1RM: null, targetDate: null, createdAt: '1', updatedAt: nextStamp(), achievedAt: null, pending: 'put' }];
    const first = store.pushPending();
    await settle();
    vi.setSystemTime(new Date(store.goals[0]!.updatedAt!)); // genau die Millisekunde der ersten Änderung
    void store.checkAchieved({ exerciseId: 1, weight: 100, reps: 1 } as Parameters<typeof store.checkAchieved>[0]);
    s.release();
    await first;
    await settle();
    expect(s.puts).toHaveLength(2);
    expect(s.puts[1]!.body.achievedAt).toBeTruthy();
  });

  it('Befinden: gleich noch einmal korrigiert', async () => {
    const s = slowFirstPut();
    const app = useAppStore();
    const save = (sleep: number) => {
      app.openCheckIn(DAY);
      Object.assign(app.checkIn, { sleep, energy: 3, soreness: 3, mood: 3 });
      return app.saveCheckIn();
    };
    const first = save(2);
    await settle();
    const second = save(5);
    s.release();
    await Promise.all([first, second]);
    expect(s.puts.map((p) => p.body.sleep)).toEqual([2, 5]);
    expect(app.wellness[0]).toMatchObject({ sleep: 5, pending: false });
  });
});

describe('Athletenprofil', () => {
  it('späte Antwort auf den alten Stand überschreibt die neue, noch nicht gesendete Änderung nicht', async () => {
    const s = slowFirstPut((b) => b);
    const ai = useAiStore();
    ai.profile = { ...ai.profile, heightCm: 180, pending: true };
    const background = ai.loadProfile();
    await settle();
    s.fail = true; // Netz bricht weg, bevor die zweite Änderung ankommt
    await ai.saveProfile({ ...ai.profile, heightCm: 181 });
    s.release();
    await background;
    expect(ai.profile).toMatchObject({ heightCm: 181, pending: true });
  });

  it('langsames Laden überschreibt eine Änderung aus der Zwischenzeit nicht', async () => {
    const ai = useAiStore();
    let answer!: () => void;
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === 'PUT') throw new TypeError('Failed to fetch');
      return new Promise<Response>((r) => { answer = () => r(json({ heightCm: 170 })); });
    }));
    const loading = ai.loadProfile();
    await settle();
    await ai.saveProfile({ ...ai.profile, heightCm: 181 });
    answer();
    await loading;
    expect(ai.profile).toMatchObject({ heightCm: 181, pending: true });
  });
});
