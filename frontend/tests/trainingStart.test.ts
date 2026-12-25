// @vitest-environment happy-dom
// «Тренировка» vor dem Start: «Начать» startet genau die Einheit, die auch «Главная» anbietet.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useAppStore } from '../src/stores/app';
import { usePlannedStore } from '../src/stores/planned';
import { useOnboardingStore } from '../src/stores/onboarding';
import { usualMinutes } from '../src/lib/workout';
import { appearance } from '../src/lib/theme';
import TodayHero from '../src/components/workout/TodayHero.vue';
import TrainingStart from '../src/components/workout/TrainingStart.vue';
import type { TrainingProgram, Workout } from '../src/types';

const FRIDAY = 25; // 25.12.2026
const at = (day: number, h = 18, m = 0) => new Date(2026, 11, day, h, m);
const workout = (date: Date, over: Partial<Workout> = {}) => ({ id: date.getTime(), clientId: `w-${date.getTime()}`, date: date.toISOString(), workoutType: 'Gym', sessionRpe: 6, durationSeconds: 3600, sets: [], ...over }) as unknown as Workout;
const set = (exerciseId: number, name: string) => ({ exerciseId, exerciseName: name, weight: 60, reps: 5 }) as unknown as Workout['sets'][number];
const weeks = () => [23, 21, 16, 14, 9, 2].map((d) => workout(at(d)));
const plan = (over: Partial<TrainingProgram> = {}) => ({
  id: 1, name: 'P', isActive: true, trainingDays: 0b10000, matchDays: 0, teamDays: 0, weeks: 8, startedAt: '2026-12-01T00:00:00Z',
  days: [{ id: 5, position: 0, name: 'Pull day', exercises: [{ exerciseId: 1, sets: 3 }, { exerciseId: 2, sets: 3 }] }], ...over,
}) as unknown as TrainingProgram;

function open({ now = at(FRIDAY), history = weeks(), programs = [plan()] as TrainingProgram[], known = false } = {}) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.clock = now.getTime();
  app.history = history;
  app.programs = programs;
  app.historyKnown = known;
  const w = mount(TrainingStart, { global: { stubs: { ExerciseCatalog: true } } });
  return { app, w, title: () => w.get('h1').text(), start: () => w.get('[data-test=start-session]'), details: () => w.find('[data-test=training-details]') };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); })); // alles hier muss ohne Netz gehen
});

describe('the start button', () => {
  test('plan day today: name, number of exercises, one tap starts it offline', async () => {
    const { app, w, title, start } = open();
    expect(title()).toBe('Pull day');
    expect(w.get('[data-test=training-facts]').text()).toBe('2 exercises');
    expect(start().classes()).not.toContain('is-quiet');
    expect(mount(TodayHero).get('h1').text()).toBe('Pull day'); // «Главная» sagt dasselbe
    await start().trigger('click');
    await flushPromises();
    expect(app.session.plan?.dayId).toBe(5);
  });

  test('close to a match: plain words on both screens, no "MD-2"', () => {
    const { w, details } = open({ programs: [plan({ matchDays: 0b1000000 })] }); // Spiel am Sonntag
    const line = 'Two days before the match: 15% fewer sets';
    expect(details().text()).toBe(line);
    const home = mount(TodayHero);
    expect(home.get('[data-test=today-md]').text()).toBe(line);
    expect(w.text() + home.text()).not.toMatch(/MD[-+]\d/);
  });

  test('minutes only when this day was trained before', () => {
    expect(open().w.get('[data-test=training-facts]').text()).not.toContain('min');
    setActivePinia(createPinia());
    const history = [workout(at(18), { programDayId: 5, durationSeconds: 53 * 60 }), ...weeks()];
    expect(open({ history }).w.get('[data-test=training-facts]').text()).toBe('2 exercises · ~55 min');
  });

  test('last result of the first exercise that was done before; a tap opens its progress', async () => {
    expect(open().w.find('[data-test=last-result]').exists()).toBe(false); // noch nie gemacht: nichts erfinden
    setActivePinia(createPinia());
    const warmup = { ...set(2, 'Row'), weight: 20, isWarmup: true } as Workout['sets'][number];
    const { app, w } = open({ history: [workout(at(18), { sets: [set(2, 'Row'), warmup] }), workout(at(11), { sets: [{ ...set(2, 'Row'), weight: 55 } as Workout['sets'][number]] })] });
    const last = w.get('[data-test=last-result]');
    expect(last.text()).toContain('60 kg × 5');
    await last.trigger('click');
    expect([app.tab, app.dataPage, app.progress.key]).toEqual(['Data', 'progress', 'id:2']);
  });

  test('picture follows the main muscle group; only for the looks with pictures', async () => {
    const { app, w } = open();
    app.exercises = [{ id: 1, name: 'Squat', category: 'Gym', muscleGroup: 'Legs', trackingType: 'WeightReps' }, { id: 2, name: 'Row', category: 'Gym', muscleGroup: 'Legs', trackingType: 'WeightReps' }];
    await flushPromises();
    expect(w.get('[data-test=page-picture]').attributes('data-picture')).toBe('legs');
    appearance.value = { theme: 'matchday', scheme: 'dark' };
    await flushPromises();
    expect(w.find('[data-test=page-picture]').exists()).toBe(false);
    appearance.value = { theme: 'sky', scheme: 'auto' };
  });

  test('rest day: the next plan day can be started, but quietly and with the reason', async () => {
    const { app, title, start, details } = open({ now: at(FRIDAY - 1), history: [] });
    expect(title()).toBe('Pull day');
    expect(start().classes()).toContain('is-quiet');
    expect(details().text()).toContain('Tomorrow in your plan');
    await start().trigger('click');
    await flushPromises();
    expect(app.session.plan?.dayId).toBe(5);
  });

  test('midnight: tomorrow becomes today without reopening', async () => {
    const { app, start } = open({ now: at(FRIDAY - 1, 23, 59), history: [] });
    expect(start().classes()).toContain('is-quiet');
    app.clock = at(FRIDAY, 0, 1).getTime();
    await flushPromises();
    expect(start().classes()).not.toContain('is-quiet');
  });

  test('no plan: the start button opens the exercise picker, no second button for the same thing', async () => {
    const { app, w, title, start } = open({ programs: [] });
    expect(title()).toBe('Ready to train?');
    expect(w.find('[data-test=start-empty]').exists()).toBe(false);
    await start().trigger('click');
    expect(app.picker.open).toBe(true);
    expect(app.sessionActive).toBe(false);
  });

  test('newcomer: first workout, nothing to repeat', () => {
    const { w, title } = open({ programs: [], history: [], known: true });
    expect(title()).toBe('Ready for your first workout?');
    expect(w.find('[data-test=start-repeat]').exists()).toBe(false);
  });

  test('a workout that replaces the plan day is what the start button starts', async () => {
    const { title, start } = open();
    const planned = usePlannedStore();
    planned.items = [{ clientId: 'pl-1', date: '2026-12-25', title: 'Hotel workout', category: 'Gym', source: 'coach', status: 'planned', replacesPlan: true, exercises: [{ exerciseId: 1, sets: 3 }] }] as never;
    await flushPromises();
    expect(title()).toBe('Hotel workout');
    await start().trigger('click');
    await flushPromises();
    expect(useAppStore().session.plan?.plannedId).toBe('pl-1');
  });
});

describe('the other ways in', () => {
  test('repeat takes the last workout with sets, not a match or team training', async () => {
    const history = [
      workout(at(24), { workoutType: 'Match' }), workout(at(23), { workoutType: 'Team' }),
      workout(at(22), { sets: [set(8, 'Cable Tricep Pushdown')] }), workout(at(20), { sets: [set(9, 'Row')] }),
    ];
    const { app, w } = open({ history });
    const repeat = w.get('[data-test=start-repeat]');
    expect(repeat.attributes('aria-label')).toContain('Cable Tricep') // Übung 8;
    expect(repeat.text()).toContain('3 days ago');
    await repeat.trigger('click');
    await flushPromises();
    expect(app.session.order).toEqual([8]);
  });

  test('empty workout, match and team training are one tap away', async () => {
    const { app, w } = open();
    await w.get('[data-test=start-empty]').trigger('click');
    expect(app.picker.open).toBe(true);
    await w.get('[data-test=log-match]').trigger('click');
    expect(app.matchModal.open).toBe(true);
    await w.get('[data-test=log-team]').trigger('click');
    expect(app.teamModal.open).toBe(true);
  });

  test('team training on the plan today is marked until it is logged', () => {
    const { w } = open({ programs: [plan({ teamDays: 0b10000 } as never)] });
    expect(w.get('[data-test=log-team]').classes()).toContain('is-due');
    expect(w.get('[data-test=log-team]').text()).toContain('today');
  });

  test('without football only repeat and empty are left', () => {
    const history = [workout(at(22), { sets: [set(8, 'Cable Tricep Pushdown')] })];
    useAppStore().user = { userId: 7, username: 'tester' };
    useOnboardingStore().setSport('gym');
    const { w } = open({ history });
    expect(w.findAll('.quick').map((b) => b.attributes('data-test'))).toEqual(['start-repeat', 'start-empty']);
  });
});

describe('catalog', () => {
  test('opens on tap with Gym/Field, back clears the search', async () => {
    const { app, w } = open();
    expect(w.findComponent({ name: 'ExerciseCatalog' }).exists()).toBe(false);
    await w.get('[data-test=open-catalog]').trigger('click');
    expect(w.findComponent({ name: 'ExerciseCatalog' }).exists()).toBe(true);
    expect(w.find('[data-test=start-session]').exists()).toBe(false);
    await w.get('[data-area=Football]').trigger('click');
    expect(app.area).toBe('Football');
    app.search = 'sprint';
    await w.get('[data-test=catalog-back]').trigger('click');
    expect(w.find('[data-test=start-session]').exists()).toBe(true);
    expect(app.search).toBe('');
  });
});

describe('usual minutes', () => {
  const w = (day: number, minutes: number, programDayId: number | null = 5) => ({ date: at(day).toISOString(), programDayId, durationSeconds: minutes * 60 });
  test('median of the last three, a forgotten "Finish" does not bend it', () => {
    expect(usualMinutes([w(1, 90), w(5, 52), w(10, 200), w(15, 57)], 5)).toBe(55);
    expect(usualMinutes([w(5, 40), w(10, 240)], 5)).toBe(40);
  });
  test('unknown stays unknown', () => {
    expect(usualMinutes([w(5, 52, 6), w(6, 52, null), w(7, 1)], 5)).toBeNull();
    expect(usualMinutes([w(5, 52, null)], null)).toBeNull();
  });
});
