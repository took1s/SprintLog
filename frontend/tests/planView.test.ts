// @vitest-environment happy-dom
// «План»: gewählter Tag, Seiten hinter den Zeilen, Einstieg über den Check-in.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import PlanView from '../src/components/PlanView.vue';
import { useAppStore } from '../src/stores/app';
import type { TrainingProgram } from '../src/types';

const day = (id: number, name: string) => ({ id, name, position: id, exercises: [{ id, exerciseId: 1, exerciseName: 'Bench Press', trackingType: 'WeightReps', sets: 4, repsMin: 8, repsMax: 8, restSeconds: 90 }] });
const program = (over = {}) => ({ id: 1, name: 'P', goal: 'Strength', isActive: true, trainingDays: 0b0010001, matchDays: 0, teamDays: 0, weeks: 8, startedAt: '2026-12-01T00:00:00Z', days: [day(1, 'Legs'), day(2, 'Pull')], ...over }) as unknown as TrainingProgram;
function setup(programs: TrainingProgram[] = []) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  app.clock = new Date(2026, 11, 25, 12).getTime(); // Freitag
  app.programs = programs;
  return { app, w: mount(PlanView, { attachTo: document.body }) };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  document.body.innerHTML = '';
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('PlanView', () => {
  test('today is open with exercises and one main button, another day replaces it', async () => {
    const { w } = setup([program()]);
    const detail = () => w.get('[data-test=plan-day]').text();
    expect(detail()).toContain('Pull');
    expect(detail()).toContain('4 × 8');
    expect(w.get('[data-test=plan-week-title]').text()).toBe('Week 4 of 8');
    expect(w.get('[data-test=plan-week-line]').text()).toBe('0 of 2 done');
    // «Начать» steht über den Übungen: auch bei langer Liste ohne Scrollen erreichbar
    expect(detail().indexOf('Start')).toBeLessThan(detail().indexOf('4 × 8'));
    expect(w.findAll('[data-test=plan-start]')).toHaveLength(1);
    await w.get('[data-day="2026-12-26"]').trigger('click');
    expect(detail()).toContain('Rest');
    expect(w.find('[data-test=plan-start]').exists()).toBe(false);
    await w.get('[data-day="2026-12-21"]').trigger('click');
    expect(detail()).toContain('not logged');
    expect(w.find('[data-test=plan-start-other]').exists()).toBe(true);
  });

  test('fewer sets before the match are explained in words, without MD codes', () => {
    const { w } = setup([program({ matchDays: 0b1000000 })]);
    expect(w.get('[data-test=plan-lighter]').text()).toBe('Two days before the match: 15% fewer sets');
    expect(w.text()).not.toMatch(/MD[+-]/);
  });

  test('without a plan it offers one instead of a rest day', async () => {
    const { w, app } = setup();
    expect(w.get('[data-test=plan-day]').text()).toContain('No plan yet');
    await w.get('[data-test=open-builder]').trigger('click');
    expect(app.planBuilder.open).toBe(true);
    await w.get('[data-test=open-library]').trigger('click');
    expect(w.get('[data-test=plan-page]').attributes('data-page')).toBe('library');
  });

  test('without a plan but trained today: the workout is shown and a plan is still one tap away', async () => {
    const app = useAppStore();
    app.history = [{ id: 1, clientId: 'w', date: new Date(2026, 11, 25, 9).toISOString(), workoutType: 'Gym', durationSeconds: 3000, sets: [{ exerciseId: 1, weight: 60, reps: 5 }] }] as unknown as typeof app.history;
    const { w } = setup();
    expect(w.get('[data-event=logged]').text()).toContain('1 set');
    expect(w.find('[data-test=open-builder]').exists()).toBe(true);
  });

  test('every former section is one row away and comes back to the week', async () => {
    const { w } = setup([program(), program({ id: 2, isActive: false })]);
    const ids = w.findAll('[data-plan-row]').map((r) => r.attributes('data-plan-row')!);
    expect(ids).toEqual(['program', 'routines', 'planned', 'goals', 'wellness', 'load', 'library', 'own']);
    const inside: Record<string, string> = { program: 'plan-program', routines: 'routines-panel', planned: 'planned-panel', goals: 'goals-panel', wellness: 'wellness-card', load: 'plan-load', library: 'plan-library', own: 'plan-own' };
    for (const id of ids) {
      await w.get(`[data-plan-row="${id}"]`).trigger('click');
      expect(w.find(`[data-test=${inside[id]}]`).exists(), id).toBe(true);
      await w.get('[data-test=plan-back]').trigger('click');
      expect(w.find('[data-test=plan-week]').exists()).toBe(true);
    }
  });

  test('check-in from Home opens the form right away', async () => {
    const { w, app } = setup([program()]);
    app.openCheckIn();
    await nextTick();
    expect(w.get('[data-test=plan-page]').attributes('data-page')).toBe('wellness');
    w.unmount();
    // Bitte kam, bevor der Bereich offen war (Tipp auf «Главная», Erinnerung)
    app.openCheckIn();
    const again = mount(PlanView);
    expect(again.find('[data-test=wellness-card]').exists()).toBe(true);
    again.unmount();
    // Ohne neue Bitte (Wisch zum Plan): die Woche, auch wenn die Eingabe nie abgebrochen wurde
    expect(app.checkIn.open).toBe(true);
    expect(mount(PlanView).find('[data-test=plan-page]').exists()).toBe(false);
  });

  test('switching the plan leads back to the week', async () => {
    const { w, app } = setup([program()]);
    await w.get('[data-plan-row=library]').trigger('click');
    app.programs = [program({ id: 3 })];
    await nextTick();
    expect(w.find('[data-test=plan-week]').exists()).toBe(true);
  });
});
