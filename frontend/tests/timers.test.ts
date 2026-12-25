// @vitest-environment happy-dom
// -15/+15 s und "Zurückholen" für alle Timer: Halten (Planke), Routine, Pause - laufend und pausiert.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import type { Routine } from '@/lib/routines';
import { canAdjust } from '@/lib/timerAdjust';
import { useAppStore } from '@/stores/app';
import { useRoutinesStore } from '@/stores/routines';
import { useUiStore } from '@/stores/ui';
import HoldTimer from '@/components/workout/HoldTimer.vue';
import RestTimer from '@/components/RestTimer.vue';
import RoutinePlayer from '@/components/RoutinePlayer.vue';

const START = new Date(2026, 10, 12, 18, 0, 0).getTime();
const ID = 'rt-test0001';
const routine = (): Routine => ({
  clientId: ID, title: 'Core', kind: 'mobility', days: 127, startDate: '2026-01-01', endDate: null, reason: null, source: 'user',
  steps: [{ name: 'Planke', dose: '1 x 40 s', exerciseId: null }, { name: 'Kniebeuge', dose: '1 x 10', exerciseId: null }],
  timesPerDay: 1, doneDates: [], times: [], pain: [], createdAt: '1', updatedAt: '1',
});
let app: ReturnType<typeof useAppStore>;
const undo = () => { const ui = useUiStore(); ui.runAction(ui.toasts.at(-1)!.id); return flushPromises(); };
const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  setActivePinia(createPinia());
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })));
  app = useAppStore();
  app.user = { userId: 7, username: 'tester' } as typeof app.user;
  app.settings = { ...app.settings, sound: false, vibration: false };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('Kürzen nur, wenn danach Zeit bleibt', () => {
  expect([canAdjust(15, -15), canAdjust(15.5, -15), canAdjust(3600, 15), canAdjust(1, 15)]).toEqual([false, true, false, true]);
});

describe('Halten (Planke)', () => {
  function plank(target = 30) {
    app.exercises = [{ id: 47, name: 'Plank', category: 'Gym', muscleGroup: 'Core', trackingType: 'Time' }] as unknown as typeof app.exercises;
    app.holdTimer = { exerciseId: 47, target, startedAt: Date.now(), pausedAt: null, pausedMs: 0, sides: 1, side: 1, lead: 3, firstSide: null };
    return mount(HoldTimer);
  }
  const clock = (w: ReturnType<typeof plank>) => w.get('[data-test=hold-clock]').text();

  it('+15 laufend und pausiert, -15 zurück; zu kurz ist gesperrt', async () => {
    const w = plank();
    await pass(13_000); // 3 s Vorlauf + 10 s
    expect(clock(w)).toBe('0:20');
    await w.get('[data-test=hold-plus]').trigger('click');
    expect(clock(w)).toBe('0:35');
    await w.findAll('button').find((b) => b.text() === 'Pause')!.trigger('click');
    await w.get('[data-test=hold-minus]').trigger('click');
    await w.get('[data-test=hold-plus]').trigger('click');
    await w.get('[data-test=hold-minus]').trigger('click');
    await pass(60_000);
    expect(clock(w)).toBe('0:20');
    await w.get('[data-test=hold-minus]').trigger('click');
    expect(clock(w)).toBe('0:05');
    expect(w.get('[data-test=hold-minus]').attributes('disabled')).toBeDefined();
    w.unmount();
  });

  it('abgebrochen und zurückgeholt: pausiert an derselben Stelle', async () => {
    const w = plank();
    await pass(13_000);
    await w.get('[data-test=hold-cancel]').trigger('click');
    expect(app.holdTimer).toBeNull();
    expect(useUiStore().toasts.at(-1)!.message).toBe('Plank: timer closed'); // eindeutig neben "Rest timer closed"
    await pass(4_000);
    await undo();
    expect(clock(w)).toBe('0:20');
    expect(app.holdTimer!.pausedAt).not.toBeNull();
    w.unmount();
  });

  it('inzwischen läuft ein neuer Timer: Zurückholen überschreibt ihn nicht', async () => {
    const w = plank();
    app.cancelHold();
    app.holdTimer = { exerciseId: 47, target: 60, startedAt: Date.now(), pausedAt: null, pausedMs: 0, sides: 1, side: 1, lead: 3, firstSide: null };
    await undo();
    expect(app.holdTimer!.target).toBe(60);
    w.unmount();
  });
});

describe('Pause', () => {
  it('geschlossen und zurückgeholt: das alte Ende gilt, die Zeit dazwischen zählt', async () => {
    const w = mount(RestTimer);
    app.startTimer(90);
    await flushPromises();
    await w.get('[data-test=rest-plus]').trigger('click');
    await w.get('[data-test=rest-close]').trigger('click');
    expect(app.timer.endAt).toBeNull();
    await pass(5_000);
    await undo();
    expect(app.timer).toEqual({ endAt: START + 105_000, duration: 105 });
    w.unmount();
  });

  it('Meldung stapelt sich nicht: nächste Pause oder Trainingsende räumt sie weg', () => {
    const messages = () => useUiStore().toasts.map((x) => x.message);
    app.startTimer(90);
    app.dismissTimer();
    expect(messages()).toEqual(['Rest timer closed']);
    app.startTimer(60);
    expect(messages()).toEqual([]);
    expect(app.timer.duration).toBe(60);
    app.dismissTimer();
    app.stopTimer();
    expect(messages()).toEqual([]);
  });
});

describe('Routine', () => {
  async function open() {
    const s = useRoutinesStore();
    s.routines = [routine()];
    s.openPlayer(ID);
    const w = mount(RoutinePlayer);
    await flushPromises();
    return { w, s, time: () => w.get('[data-test=player-time]').text() };
  }

  it('-15/+15 laufend und pausiert', async () => {
    const { w, time } = await open();
    await pass(10_000);
    expect(time()).toBe('30');
    await w.get('[data-test=player-minus]').trigger('click');
    expect(time()).toBe('15');
    expect(w.get('[data-test=player-minus]').attributes('disabled')).toBeDefined();
    await w.get('[data-test=player-pause]').trigger('click');
    await w.get('[data-test=player-plus]').trigger('click');
    await pass(20_000);
    expect(time()).toBe('30');
    w.unmount();
  });

  it('im ersten Schritt geschlossen, zurückgeholt nach Mitternacht: gleiche Restzeit, zählt für den Starttag', async () => {
    vi.setSystemTime(new Date(2026, 10, 12, 23, 59, 45));
    app.clock = Date.now();
    const { w, s, time } = await open();
    await pass(12_000);
    await w.get('[data-test=player-close]').trigger('click');
    expect(s.playerId).toBeNull();
    await pass(5_000);
    app.clock = Date.now();
    await undo();
    expect(time()).toBe('28');
    await w.get('[data-test=player-skip]').trigger('click');
    while (!w.find('[data-test=player-finished]').exists()) await w.get('[data-test=player-skip]').trigger('click');
    expect(s.byId(ID)!.doneDates).toEqual(['2026-11-12']);
    w.unmount();
  });
});
