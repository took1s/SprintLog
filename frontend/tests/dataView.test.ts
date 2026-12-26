// @vitest-environment happy-dom
// «Данные»: Kacheln mit echten Werten, ehrliche Leere, Seiten dahinter, Sprünge von anderen Bereichen.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import DataView from '../src/components/data/DataView.vue';
import HomeNumbers from '../src/components/workout/HomeNumbers.vue';
import { useAppStore } from '../src/stores/app';
import { useAthleteStore } from '../src/stores/athlete';
import { useAiStore } from '../src/stores/ai';
import { handleBack } from '../src/lib/androidBack';
import { latestRecord, latestTest, monthRunning, weekTotal } from '../src/lib/dataTiles';
import { computeRecords, weeklyTotals } from '../src/lib/analytics';
import { sparkPoints } from '../src/lib/progress';
import type { TestResult } from '../src/lib/fitnessTests';
import type { Workout } from '../src/types';

const NOW = new Date(2026, 11, 25, 12); // Freitag
const at = (month: number, day: number, h = 9) => new Date(2026, month - 1, day, h).toISOString();
const set = (weight: number, reps = 5, exerciseId = 1, exerciseName = 'Bench Press') => ({ exerciseId, exerciseName, weight, reps, trackingType: 'WeightReps' });
let id = 0;
const workout = (date: string, sets: unknown[] = [set(60)], over = {}) => ({ id: ++id, clientId: `w${id}`, date, workoutType: 'Gym', durationSeconds: 3000, sets, ...over }) as unknown as Workout;
const result = (test: string, day: string, value: number, over = {}) => ({ clientId: `${test}${day}`, test, day, value, updatedAt: '', ...over }) as TestResult;

function setup({ history = [] as Workout[], known = true } = {}) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.clock = NOW.getTime();
  app.history = history;
  app.historyKnown = known;
  app.tab = 'Data';
  const w = mount(DataView, { attachTo: document.body, global: { stubs: { OverviewPanel: true, ProgressPanel: true } } });
  return { app, w, tile: (s: string) => w.get(`[data-section=${s}]`), page: () => { const p = w.find('[data-test=data-page]'); return p.exists() ? p.attributes('data-page') : null; } };
}

// Seiten laden nach (chart.js): erst fertig werden lassen, sonst endet der Lauf mitten im Import
enableAutoUnmount(afterEach);
afterEach(() => vi.dynamicImportSettled());

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  document.body.innerHTML = '';
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); })); // alles hier muss ohne Netz gehen
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('tiles', () => {
  test('a new user sees no invented numbers', () => {
    const { w, tile } = setup();
    for (const s of ['progress', 'records', 'history', 'body', 'sleep', 'calendar', 'tests']) expect(tile(s).text(), s).toContain('no entries');
    expect(w.find('.dt-value').exists()).toBe(false);
    expect(w.find('.dt-line').exists()).toBe(false);
  });

  test('offline on a new device: "not loaded", never "no entries" for workouts', async () => {
    const { app, tile } = setup({ known: false });
    expect(tile('history').text()).toContain('not loaded');
    app.loadingHistory = true;
    await nextTick();
    expect(tile('history').text()).toContain('Loading');
  });

  test('numbers come from the entries', async () => {
    const { tile } = setup({ history: [
      workout(at(12, 23), [set(82.5), set(80)], { durationSeconds: 52 * 60 }), workout(at(12, 21), [set(100, 10)]), workout(at(12, 7), [set(70)]), workout(at(11, 20), [set(60)]),
    ] });
    const athlete = useAthleteStore();
    athlete.daily = [{ day: '2026-12-20', weightKg: 76 }, { day: '2026-12-24', weightKg: 75.5, sleepMinutes: 440 }];
    athlete.addProtein(45, '2026-12-25');
    athlete.tests = [result('sprint30', '2026-10-01', 4.3), result('sprint30', '2026-12-01', 4.21), result('cmj', '2026-12-01', 40)];
    await nextTick();
    expect(tile('progress').text()).toMatch(/Bench Press\s*82\.5\s*kg.*\+38\s*% since the start/); // 60 -> 82,5 kg
    expect(tile('overview').text()).toMatch(/1,813\s*kg this week/); // 812,5 + 1000 kg
    expect(tile('records').text()).toMatch(/100\s*kg.*Bench Press/);
    expect(tile('history').text()).toMatch(/52\s*min.*2 days ago/);
    expect(tile('body').text()).toMatch(/75\.5\s*kg.*yesterday · protein 45 g/);
    expect(tile('sleep').text()).toMatch(/7:20\s*h.*yesterday/);
    expect(tile('calendar').text()).toMatch(/3\s*workouts.*December/);
    expect(tile('tests').text()).toMatch(/4\.21\s*s.*30 m sprint/);
    expect(tile('sleep').find('.dt-line').exists()).toBe(false); // eine Nacht ist kein Verlauf
  });

  test('a workout without a duration shows when it was, not 0 minutes', () => {
    const { tile } = setup({ history: [workout(at(12, 24), [set(60)], { durationSeconds: null })] });
    expect(tile('history').text()).toContain('yesterday');
    expect(tile('history').text()).not.toContain('min');
  });
});

describe('pages', () => {
  test('every former section is one tap away and comes back to the tiles', async () => {
    const { w, app, page } = setup({ history: [workout(at(12, 23))] });
    useAiStore().status = { enabled: true } as never;
    await nextTick();
    const all = w.findAll('[data-section]').map((x) => x.attributes('data-section')!);
    expect([...all].sort()).toEqual(['ai', 'body', 'calendar', 'history', 'overview', 'progress', 'records', 'sleep', 'tests', 'watch']);
    for (const s of all) {
      await w.get(`[data-section=${s}]`).trigger('click');
      expect(page(), s).toBe(s);
      expect(handleBack()).toBe(true); // Zurück-Taste von Android drückt denselben Knopf
      await nextTick();
      expect(app.dataPage).toBeNull();
      expect(w.find('[data-test=data-tiles]').exists()).toBe(true);
    }
  });

  test('record -> exercise -> back to the records -> back to the tiles', async () => {
    const { w, app, page } = setup({ history: [workout(at(12, 23))] });
    await w.get('[data-section=records]').trigger('click');
    app.openProgress('id:1');
    await nextTick();
    expect(page()).toBe('progress');
    await w.get('[data-test=data-back]').trigger('click');
    expect(page()).toBe('records');
    await w.get('[data-test=data-back]').trigger('click');
    expect(page()).toBeNull();
  });

  test('back returns to the scroll position', async () => {
    const { w } = setup();
    vi.stubGlobal('scrollY', 420);
    await w.get('[data-section=watch]').trigger('click');
    await flushPromises();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    await w.get('[data-test=data-back]').trigger('click');
    await flushPromises();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 420);
  });

  test('links from other screens open the right page, leaving the tab closes it', async () => {
    const { app, page } = setup();
    app.openCalendarDay('2026-12-20');
    await nextTick();
    expect(page()).toBe('calendar');
    app.tab = 'Home';
    await nextTick();
    expect(app.dataPage).toBeNull();
    useAthleteStore().addProtein(30, '2026-12-25');
    const rings = mount(HomeNumbers);
    await rings.get('[data-number=protein]').trigger('click');
    expect([app.tab, app.dataPage]).toEqual(['Data', 'body']);
    app.tab = 'Home';
    await nextTick();
    app.openProgress('id:1');
    await nextTick();
    expect([app.tab, app.dataPage]).toEqual(['Data', 'progress']);
  });
});

describe('line of one exercise', () => {
  const legs = (day: number, kg: number) => workout(at(12, day), [set(kg, 5, 2, 'Leg Extensions')]);

  test('the most frequent exercise first, a chip changes it, a tap opens exactly that one', async () => {
    const { app, w, tile, page } = setup({ history: [
      workout(at(12, 20), [set(80)]), workout(at(12, 10), [set(90)]), workout(at(12, 1), [set(100)]), legs(24, 120), legs(12, 110), workout(at(12, 24), [set(20, 10, 3, 'Curl')]),
    ] });
    const lines = () => w.findAll('.pl-line');
    expect(tile('progress').text()).toContain('Bench Press');
    expect(w.findAll('[data-lift]').map((c) => c.text())).toEqual(['Bench Press', 'Leg Extensions']); // Curl: nur ein Wert, keine Linie
    expect(w.get('[data-test=data-change]').text()).toMatch(/^−20/);
    expect(w.get('[data-test=data-change]').classes()).not.toContain('is-up'); // Rückgang nie grün
    expect(w.findAll('.pl-record')).toHaveLength(1);
    await w.findAll('[data-lift]')[1]!.trigger('click');
    expect(page()).toBeNull();
    expect(tile('progress').text()).toMatch(/Leg Extensions\s*120\s*kg/);
    expect(w.get('[data-test=data-change]').classes()).toContain('is-up');
    expect(lines()).toHaveLength(1);
    await w.get('[data-test=data-chart]').trigger('click');
    expect(page()).toBe('progress');
    expect(app.records.get(app.progress.key)?.name).toBe('Leg Extensions');
  });

  test('a single session: the value, but no line and no growth', () => {
    const { w, tile } = setup({ history: [workout(at(12, 20))] });
    expect(tile('progress').text()).toMatch(/Bench Press\s*60\s*kg/);
    expect(w.find('[data-test=progress-line]').exists()).toBe(false);
    expect(w.find('[data-test=data-change]').exists()).toBe(false);
    expect(w.find('[data-test=data-chips]').exists()).toBe(false);
  });

  test('an old record outside the last 3 months is not drawn as one', () => {
    const { w } = setup({ history: [workout(at(12, 20), [set(80)]), workout(at(12, 1), [set(75)]), workout(at(3, 1), [set(130)])] });
    expect(w.find('.pl-record').exists()).toBe(false);
    expect(w.get('[data-test=data-change]').text()).toMatch(/\+7.*in 3 months/);
  });
});

describe('dataTiles', () => {
  test('weeks: volume, or sessions when nothing was lifted', () => {
    expect(weekTotal(weeklyTotals([workout(at(12, 22)), workout(at(12, 15), [set(120)])], 12, NOW))).toMatchObject({ metric: 'volume', current: 300 });
    expect(weekTotal(weeklyTotals([workout(at(12, 22), [], { workoutType: 'Match' })], 12, NOW))).toMatchObject({ metric: 'sessions', current: 1 });
    expect(weekTotal(weeklyTotals([], 12, NOW))).toEqual({ metric: 'volume', current: 0 });
  });

  test('latest record: a first try does not beat a real improvement', () => {
    const list = [...computeRecords([workout(at(12, 24), [set(20, 10, 2, 'Curl')]), workout(at(12, 20), [set(90)]), workout(at(12, 1), [set(80)])]).values()];
    expect(latestRecord(list)?.exerciseId).toBe(1);
    expect(latestRecord(list.filter((r) => r.exerciseId === 2))?.exerciseId).toBe(2);
    expect(latestRecord([])).toBeNull();
  });

  test('month: counts up to today, midnight belongs to the new day', () => {
    const days = monthRunning([{ date: at(12, 1, 0) }, { date: new Date(2026, 10, 30, 23, 59).toISOString() }, { date: at(12, 25) }, { date: at(12, 25) }], NOW);
    expect(days).toHaveLength(25);
    expect([days[0], days[23], days[24]]).toEqual([1, 1, 3]);
    expect(monthRunning([{ date: at(12, 31) }], new Date(2027, 0, 1, 0, 1))).toEqual([0]);
  });

  test('latest test skips deleted results and prefers the 30 m sprint on the same day', () => {
    expect(latestTest([result('sprint10', '2026-12-01', 1.8), result('sprint30', '2026-12-01', 4.2)])?.id).toBe('sprint30');
    expect(latestTest([result('cmj', '2026-12-02', 40, { pending: 'delete' }), result('cmj', '2026-11-02', 38)])?.value).toBe(38);
    expect(latestTest([])).toBeNull();
  });

  test('a tiny change stays a small wiggle', () => {
    const ys = (min: number) => sparkPoints([75.4, 75.5], 100, 34, 2, min).split(' ').map((p) => Number(p.split(',')[1]));
    expect(Math.abs(ys(0)[0]! - ys(0)[1]!)).toBe(30);
    expect(Math.abs(ys(2)[0]! - ys(2)[1]!)).toBeLessThan(2);
  });
});
