// @vitest-environment happy-dom
// Vier Bereiche (Start, Training, Plan, Daten): was öffnet welchen Bereich und wohin zeigt der Umschalter Gym/Platz?
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { useRemindersStore } from '../src/stores/reminders';
import App from '../src/App.vue';
import TodayTodo from '../src/components/workout/TodayTodo.vue';
import type { Exercise, TrainingProgram, Workout } from '../src/types';

const bench: Exercise = { id: 1, name: 'Bench Press', category: 'Gym', muscleGroup: 'Chest', trackingType: 'WeightReps' };
const sprint: Exercise = { id: 12, name: 'Sprints', category: 'Football', muscleGroup: 'Legs', trackingType: 'DistanceTime' };

function signedIn() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.exercises = [bench, sprint];
  return app;
}
const workout = (ex: Exercise): Workout => ({ id: 5, date: new Date().toISOString(), workoutType: ex.category, sets: [{ exerciseId: ex.id, exerciseName: ex.name, weight: 50, reps: 5, distance: 20, time: 3 }] }) as unknown as Workout;

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('areas', () => {
  test('the app starts on Home', () => {
    expect(signedIn().tab).toBe('Home');
  });

  test('a workout started from Home opens Training', async () => {
    const app = signedIn();
    app.addExercises([bench.id]);
    await nextTick();
    expect([app.tab, app.area]).toEqual(['Training', 'Gym']);
  });

  test('logging from the plan does not pull the athlete away', async () => {
    const app = signedIn();
    app.tab = 'Plan';
    app.addExercises([bench.id]);
    await nextTick();
    expect(app.tab).toBe('Plan');
  });

  test('repeating a pitch workout switches to the pitch, a gym workout back to the gym', async () => {
    const app = signedIn();
    await app.repeatWorkout(workout(sprint));
    expect([app.tab, app.area]).toEqual(['Training', 'Football']);
    app.session = { ...app.session, sets: [], order: [], plan: null };
    await app.repeatWorkout(workout(bench));
    expect([app.tab, app.area]).toEqual(['Training', 'Gym']);
  });

  test('the catalog follows the gym/pitch switch', () => {
    const app = signedIn();
    expect(app.categoryExercises.map((e) => e.id)).toEqual([1]);
    app.area = 'Football';
    expect(app.categoryExercises.map((e) => e.id)).toEqual([12]);
  });

  test('match day: Home asks for the match until it is logged', async () => {
    const app = signedIn();
    const today = (new Date().getDay() + 6) % 7;
    app.programs = [{ id: 1, name: 'P', goal: 'Strength', weeks: 4, isActive: true, startedAt: new Date().toISOString(), trainingDays: 0, matchDays: 1 << today, days: [] } as unknown as TrainingProgram];
    const todo = mount(TodayTodo);
    expect(todo.find('[data-test=todo-match]').exists()).toBe(true);
    app.history = [{ id: 9, date: new Date().toISOString(), workoutType: 'Match', sets: [] } as unknown as Workout];
    await nextTick();
    expect(todo.find('[data-test=todo-match]').exists()).toBe(false);
  });

  test('a tapped reminder opens Home, the check-in opens Plan, a running workout stays open', async () => {
    vi.spyOn(useAppStore(), 'init').mockResolvedValue(undefined as never);
    const app = signedIn();
    app.booting = false;
    mount(App, { shallow: true });
    await flushPromises();
    const reminders = useRemindersStore();

    app.tab = 'Data';
    reminders.open('routine', 'r1');
    await nextTick();
    expect(app.tab).toBe('Home');

    reminders.open('checkIn', null);
    await nextTick();
    expect(app.tab).toBe('Plan');

    app.tab = 'Training';
    app.addExercises([bench.id]);
    await nextTick();
    reminders.open('today', null);
    await nextTick();
    expect(app.tab).toBe('Training');
  });
});
