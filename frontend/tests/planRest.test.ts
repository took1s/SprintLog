// @vitest-environment happy-dom
// "Heute Pause" und "Heute laut Plan" dürfen sich auf der Startkarte nicht widersprechen.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import TodayHero from '../src/components/workout/TodayHero.vue';
import type { TrainingProgram, Workout } from '../src/types';

const FRIDAY = 25; // 25.12.2026
const at = (day: number, h = 18, m = 0) => new Date(2026, 11, day, h, m);
const workout = (date: Date, minutes: number) => ({ id: date.getTime(), clientId: `w-${date.getTime()}`, date: date.toISOString(), workoutType: 'Gym', sessionRpe: 8, durationSeconds: minutes * 60, sets: [] }) as unknown as Workout;
/** Vier Wochen gleichmäßig; spike = am Mittwoch und Montag dieser Woche viel mehr als sonst. */
const weeks = (spike: boolean) => [workout(at(23), spike ? 200 : 60), workout(at(21), spike ? 200 : 60), workout(at(16), 60), workout(at(14), 60), workout(at(9), 60), workout(at(2), 60)];
const plan = () => ({
  id: 1, name: 'P', isActive: true, trainingDays: 0b10000, matchDays: 0, weeks: 8, startedAt: '2026-12-01T00:00:00Z',
  days: [{ id: 5, position: 0, name: 'Pull day', exercises: [{ exerciseId: 1, sets: 3 }] }],
}) as unknown as TrainingProgram;

function open({ spike = true, withPlan = true, now = at(FRIDAY) } = {}) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.clock = now.getTime();
  app.history = weeks(spike);
  app.programs = withPlan ? [plan()] : [];
  const w = mount(TodayHero, { global: { stubs: { transition: false } } });
  return { app, w, kind: () => w.get('[data-test=coach-card]').attributes('data-coach'), kicker: () => w.get('[data-test=plan-kicker]').text(), hint: () => w.find('[data-test=plan-rest-hint]') };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('plan card on a day the coach calls off', () => {
  test('load spike on a planned day: the card says the workout was planned and can wait, nothing is moved', async () => {
    const { app, w, kind, kicker, hint } = open();
    expect(kind()).toBe('rest');
    expect(kicker()).toBe('Your plan had a workout');
    expect(hint().text()).toContain('Better rest today');
    expect(w.text()).not.toContain('Today in your plan');
    expect(app.programs).toEqual([plan()]);
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
    // Trotzdem trainieren bleibt möglich
    const button = w.get('[data-test=start-plan]');
    expect(button.classes()).toContain('today-next');
    expect(button.attributes('disabled')).toBeUndefined();
    await button.trigger('click');
    await nextTick();
    expect(app.sessionActive).toBe(true);
  });

  test('usual load: the plan day stays the main button', () => {
    const { w, kind, hint } = open({ spike: false });
    expect(kind()).not.toBe('rest');
    // Der Plan-Tag ist die Überschrift - keine zweite Zeile "Heute laut Plan"
    expect(w.get('h1').text()).toBe('Pull day');
    expect(w.find('[data-test=plan-kicker]').exists()).toBe(false);
    expect(hint().exists()).toBe(false);
    expect(w.get('[data-test=start-plan]').classes()).toContain('today-cta');
  });

  test('already trained something else today: no "today in your plan" next to "rest"', () => {
    const { app, kind, kicker, hint } = open({ spike: false });
    app.history = [workout(at(FRIDAY, 10), 60), ...weeks(false)];
    return nextTick().then(() => {
      expect(kind()).toBe('rest');
      expect(kicker()).toBe('Your plan had a workout');
      expect(hint().exists()).toBe(true);
    });
  });

  test('midnight: the hint comes with the planned day and leaves with it', async () => {
    const { app, kicker, hint } = open({ now: at(FRIDAY - 1, 23, 59) });
    expect(kicker()).toBe('Tomorrow in your plan');
    expect(hint().exists()).toBe(false);
    app.clock = at(FRIDAY, 0, 1).getTime();
    await nextTick();
    expect(hint().exists()).toBe(true);
    app.clock = at(FRIDAY, 23, 59).getTime();
    await nextTick();
    expect(hint().exists()).toBe(true);
    app.clock = at(FRIDAY + 1, 0, 1).getTime();
    await nextTick();
    expect(hint().exists()).toBe(false);
    expect(kicker()).toMatch(/^Fri.* in your plan$/); // nächster Freitag
  });

  test('no plan: no plan card and no hint, an empty workout can be started', () => {
    const { w, kind, hint } = open({ withPlan: false });
    expect(kind()).toBe('rest');
    expect(hint().exists()).toBe(false);
    expect(w.find('[data-test=start-plan]').exists()).toBe(false);
    expect(w.find('[data-test=start-empty]').exists()).toBe(true);
  });
});
