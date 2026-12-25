// @vitest-environment happy-dom
// Nicht nur Fußball: ohne Fußball verschwinden Platz, Spiele und Tests - eingetragene Daten und alte Konten bleiben, wie sie sind.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { useOnboardingStore } from '../src/stores/onboarding';
import { useAthleteStore } from '../src/stores/athlete';
import { cycleDay, kindOf } from '../src/lib/schedule';
import TrainingStart from '../src/components/workout/TrainingStart.vue';
import DataTiles from '../src/components/data/DataTiles.vue';
import HistoryPanel from '../src/components/data/HistoryPanel.vue';
import PlanBuilderSheet from '../src/components/PlanBuilderSheet.vue';
import type { ProgramTemplate, Workout } from '../src/types';

const workout = (id: number, workoutType: string) => ({ id, date: new Date(Date.now() - id * 3_600_000).toISOString(), workoutType, sets: [] }) as unknown as Workout;
function signedIn() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  return { app, onboarding: useOnboardingStore() };
}
const chips = (w: ReturnType<typeof mount>) => w.findAll('.hist-chip').length;

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('without football', () => {
  test('Training has no pitch, no match and no team buttons - and comes back when switched on', async () => {
    const { app, onboarding } = signedIn();
    app.area = 'Football';
    const w = mount(TrainingStart);
    expect(w.find('[data-test=log-match]').exists()).toBe(true); // nie gefragt = Fußball
    onboarding.setSport('gym');
    await nextTick();
    expect(w.find('[data-test=log-match]').exists()).toBe(false);
    expect(w.find('[data-test=log-team]').exists()).toBe(false);
    expect(app.area).toBe('Gym');
    await w.get('[data-test=open-catalog]').trigger('click');
    expect(w.find('[data-test=area-switch]').exists()).toBe(false);
    onboarding.setSport('football');
    await nextTick();
    expect(w.find('[data-test=area-switch]').exists()).toBe(true);
  });

  test('tests are hidden, but logged results stay visible', async () => {
    const { onboarding } = signedIn();
    onboarding.setSport('gym');
    const w = mount(DataTiles);
    expect(w.find('[data-section=tests]').exists()).toBe(false);
    expect(w.findAll('.dt-grid .dt-tile')).toHaveLength(5);
    useAthleteStore().tests = [{ clientId: 'a', test: 'sprint10', day: '2026-01-01', value: 1.8, updatedAt: '' }];
    await nextTick();
    expect(w.get('[data-section=tests]').text()).toContain('1.80');
  });

  test('history keeps the filter for matches that were logged earlier', async () => {
    const { app, onboarding } = signedIn();
    app.history = [workout(1, 'Gym')];
    const w = mount(HistoryPanel);
    expect(chips(w)).toBe(6);
    onboarding.setSport('home');
    await nextTick();
    expect(chips(w)).toBe(2);
    app.history = [workout(1, 'Gym'), workout(2, 'Match')];
    await nextTick();
    expect(chips(w)).toBe(3);
  });

  test('plans: no football templates, no match day question', () => {
    const { app, onboarding } = signedIn();
    app.templates = [{ key: 'a', category: 'Football' }, { key: 'b', category: 'Gym' }] as unknown as ProgramTemplate[];
    expect(app.filteredTemplates).toHaveLength(2);
    app.planBuilder.answers.matchDay = 6;
    onboarding.setSport('gym');
    expect(app.filteredTemplates.map((x) => x.key)).toEqual(['b']);
    app.templates = [];
    app.openPlanBuilder();
    expect(app.planBuilder.answers.matchDay).toBeNull();
    const w = mount(PlanBuilderSheet, { global: { stubs: { transition: false } } });
    expect(w.find('[data-match]').exists()).toBe(false);
  });

  test('week plan: a day switches between rest and training only, an old match day can be removed', () => {
    const s = { trainingDays: 1, matchDays: 2, teamDays: 0 };
    expect(kindOf(cycleDay(s, 0, false), 0)).toBe('rest');
    expect(kindOf(cycleDay(s, 1, false), 1)).toBe('rest');
    expect(kindOf(cycleDay(s, 0), 0)).toBe('match');
  });
});
