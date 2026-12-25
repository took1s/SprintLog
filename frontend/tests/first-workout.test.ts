// @vitest-environment happy-dom
// Finale der ersten Einheit und Ein-Satz-Hinweise beim ersten Öffnen.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { useHintsStore } from '../src/stores/hints';
import { markNewcomer, useOnboardingStore } from '../src/stores/onboarding';
import WorkoutSummarySheet from '../src/components/WorkoutSummarySheet.vue';
import CoachHint from '../src/components/CoachHint.vue';
import type { TrainingProgram } from '../src/types';

const summary = (first: boolean) => ({ first, line: 'Strong work', recovery: { hours: {}, total: 0 }, at: '2026-12-22T18:00:00.000Z', sets: 12, volume: 1000, minutes: 40, rpe: 7 }) as never;
function signedIn() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  return app;
}
const sheet = () => mount(WorkoutSummarySheet, { global: { stubs: { transition: false } } });

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('first workout finale', () => {
  test('says what was saved and when the next workout is', () => {
    const app = signedIn();
    app.clock = new Date(2026, 11, 22, 19).getTime(); // Dienstag
    app.programs = [{ id: 1, name: 'P', isActive: true, trainingDays: 0b1010, matchDays: 0, days: [], weeks: 8, startedAt: '2026-12-21T00:00:00Z' }] as unknown as TrainingProgram[];
    app.summary = summary(true);
    const w = sheet();
    expect(w.find('[data-test=summary-line]').text()).toBe('Done, 12 sets logged.');
    expect(w.find('[data-test=summary-first-next]').text()).toBe('Next workout is on Thursday.');
  });

  test('without a plan it suggests a break, later workouts keep the usual line', async () => {
    const app = signedIn();
    app.summary = summary(true);
    const w = sheet();
    expect(w.find('[data-test=summary-first-next]').text()).toContain('Rest a day or two');
    app.summary = summary(false);
    await nextTick();
    expect(w.find('[data-test=summary-line]').text()).toBe('Strong work');
    expect(w.find('[data-test=summary-first-next]').exists()).toBe(false);
  });
});

describe('hints', () => {
  test('new accounts see each hint once, also after a restart', async () => {
    markNewcomer(7);
    signedIn();
    useOnboardingStore().hydrate();
    const w = mount(CoachHint, { props: { id: 'field' } });
    expect(w.text()).toContain('Log matches');
    await w.find('button').trigger('click');
    expect(w.find('[data-test=coach-hint]').exists()).toBe(false);
    useHintsStore().hydrate();
    expect([useHintsStore().visible('field'), useHintsStore().visible('plan')]).toEqual([false, true]);
  });

  test('existing accounts see none', () => {
    signedIn();
    useOnboardingStore().hydrate();
    expect(mount(CoachHint, { props: { id: 'plan' } }).find('[data-test=coach-hint]').exists()).toBe(false);
  });
});
