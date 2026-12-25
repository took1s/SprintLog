// @vitest-environment happy-dom
// Übungskarte öffnet sich Anfängern vor dem ersten Satz einer neuen Übung - und sonst niemandem.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { currentBlock, freshlyAdded } from '../src/lib/guide';
import { useAppStore } from '../src/stores/app';
import { useGuideStore } from '../src/stores/guide';
import { markNewcomer, useOnboardingStore } from '../src/stores/onboarding';
import { useTourStore } from '../src/stores/tour';
import { useUiStore } from '../src/stores/ui';
import ExerciseInfoSheet from '../src/components/ExerciseInfoSheet.vue';
import WorkoutView from '../src/components/workout/WorkoutView.vue';
import type { Exercise, Workout } from '../src/types';

const ex = (id: number, name: string) => ({ id, name, category: 'Gym', muscleGroup: 'Chest', trackingType: 'WeightReps' }) as Exercise;
const block = (id: number, sets = 0, done = false) => ({ id, sets, done });

function signedIn(on = true) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.exercises = [ex(1, 'Bench Press'), ex(30, 'Squat'), { ...ex(900, 'Meine Übung'), isCustom: true }];
  const guide = useGuideStore();
  if (on) guide.setOn(true);
  return { app, guide };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.useRealTimers();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('which exercise is next', () => {
  test('only right before its first set', () => {
    expect(currentBlock([block(1), block(2)], null)).toBe(1);
    expect(currentBlock([block(1, 2), block(2)], null)).toBeNull(); // Übung 1 läuft noch
    expect(currentBlock([block(1, 3, true), block(2)], null)).toBe(2);
    expect(currentBlock([], null)).toBeNull();
  });
  test('an exercise added after the others comes now, several picked at once come one by one', () => {
    expect(freshlyAdded([block(1, 2), block(2)], [block(1, 2)])).toBe(2);
    expect(currentBlock([block(1, 2), block(2)], 2)).toBe(2);
    expect(freshlyAdded([block(1), block(2)], [block(1)])).toBeNull();
    expect(freshlyAdded([block(1, 1), block(2)], [block(1), block(2)])).toBeNull();
  });
});

describe('who gets it', () => {
  function answer(level: 'Beginner' | 'Advanced' | null) {
    markNewcomer(7);
    const { app, guide } = signedIn(false);
    const onboarding = useOnboardingStore();
    onboarding.hydrate();
    if (level) { app.planBuilder.answers.level = level; onboarding.step = 'plan'; }
    onboarding.finish();
    return guide.on;
  }
  test('those who said "beginner"', () => expect(answer('Beginner')).toBe(true));
  test('not the experienced', () => expect(answer('Advanced')).toBe(false));
  test('not those who skipped the question', () => expect(answer(null)).toBe(false));
  test('not existing accounts, and logging out resets it', () => {
    const { guide } = signedIn(false);
    useOnboardingStore().hydrate();
    expect(guide.on).toBe(false);
    guide.setOn(true);
    useOnboardingStore().clear();
    expect(guide.on).toBe(false);
    useOnboardingStore().hydrate(); // gleiche Person meldet sich wieder an
    expect(guide.on).toBe(true);
  });
});

describe('when it opens', () => {
  test('new exercise yes; seen, done before, custom without a guide, editing an old workout no', () => {
    const { app, guide } = signedIn();
    app.addExercises([1]);
    expect(guide.due).toBe(1);
    guide.markSeen(1);
    expect(guide.due).toBeNull();
    guide.hydrate(); // Neustart
    expect(guide.seen).toEqual([1]);

    app.session.order = [30];
    expect(guide.due).toBe(30);
    app.session.editing = { id: 5 } as never;
    expect(guide.due).toBeNull();
    app.session.editing = null as never;
    app.history = [{ id: 1, date: '2026-12-01T10:00:00Z', sets: [{ exerciseId: 30, exerciseName: 'Squat', weight: 50, reps: 5, trackingType: 'WeightReps' }] }] as unknown as Workout[];
    expect(guide.due).toBeNull();
    app.session.order = [900];
    expect(guide.due).toBeNull();
  });

  test('waits for open windows, the tour and the effort question, but not longer than the rest', () => {
    const { app, guide } = signedIn();
    app.addExercises([1]);
    app.picker.open = true;
    expect(guide.due).toBeNull();
    app.picker.open = false;
    useTourStore().open = true;
    expect(guide.due).toBeNull();
    useTourStore().open = false;
    app.settings.autoTimer = true;
    app.rpePrompt = { index: 0, exerciseId: 30 };
    app.timer = { endAt: Date.now() + 60_000, duration: 60 };
    expect(guide.due).toBeNull();
    app.timer = { endAt: null, duration: 0 };
    expect(guide.due).toBe(1);
  });

  test('logging everything never depends on it: the card opens once and "stop" is remembered', async () => {
    vi.useFakeTimers();
    const { app, guide } = signedIn();
    app.settings.motivation = false;
    app.addExercises([1]);
    const ui = useUiStore();
    ui.toast('Workout started', 'success');
    ui.toast('Set deleted', 'info', { label: 'Undo', run: () => {} });
    const view = mount(WorkoutView, { global: { stubs: { transition: false, teleport: true } } });
    vi.advanceTimersByTime(600);
    await vi.dynamicImportSettled();
    expect(app.exerciseInfo).toEqual({ id: 1, source: 'guide' });
    expect(ui.toasts.map((x) => x.message)).toEqual(['Set deleted']); // Hinweise verdecken den Namen nicht, "Rückgängig" bleibt
    const card = mount(ExerciseInfoSheet, { global: { stubs: { transition: false } } });
    await card.find('[data-test=guide-off]').trigger('click');
    expect([app.exerciseInfo, guide.on]).toEqual([null, false]);
    app.quickLog(1);
    expect(app.session.sets).toHaveLength(1);
    app.addExercises([30]);
    await nextTick();
    vi.advanceTimersByTime(600);
    await vi.dynamicImportSettled();
    expect(app.exerciseInfo).toBeNull();
    guide.setOn(true);
    await nextTick();
    view.unmount(); // Tab gewechselt, bevor sie aufging
    vi.advanceTimersByTime(600);
    await vi.dynamicImportSettled();
    expect(app.exerciseInfo).toBeNull();
  });
});
