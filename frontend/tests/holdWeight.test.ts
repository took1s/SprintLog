// @vitest-environment happy-dom
// Planke mit Zusatzgewicht: Rekorde je Gewicht, Eingabe in der Einheit.
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { bestHold, computeRecords, detectPRs, metricsFor } from '@/lib/analytics';
import { describeSet } from '@/lib/format';
import { useAppStore } from '@/stores/app';
import type { Workout, WorkoutSet } from '@/types';

const plank = (time: number, weight: number | null = null): WorkoutSet => ({ exerciseId: 47, exerciseName: 'Plank', trackingType: 'Duration', time, weight } as WorkoutSet);
let id = 0;
const workout = (date: string, ...sets: WorkoutSet[]): Workout => ({ id: ++id, date, workoutType: 'Gym', durationSeconds: 600, sets } as Workout);

describe('Rekorde je Gewicht', () => {
  const list = [
    workout('2026-11-01T10:00:00', plank(60)),
    workout('2026-11-03T10:00:00', plank(40, 10)),
    workout('2026-11-05T10:00:00', plank(45, 10), plank(50, 0)),
    workout('2026-11-07T10:00:00', plank(70)),
  ];
  const r = () => computeRecords(list).get('id:47')!;

  it('Bestzeit für jedes Gewicht einzeln; 0, leer und fehlend sind dasselbe', () => {
    expect(r().holds.map((h) => [h.weight, h.value])).toEqual([[0, 70], [10, 45]]);
    expect([bestHold(r(), null), bestHold(r(), 0), bestHold(r(), 10), bestHold(r(), 12.5), bestHold(undefined, 0)]).toEqual([70, 70, 45, 0, 0]);
  });
  it('Rekord-Abzeichen: kürzer mit Gewicht ist keiner, länger beim selben Gewicht schon', () => {
    expect(detectPRs(list).events.map((e) => [e.field, e.value, e.previous, e.weight])).toEqual([['longest', 70, 60, undefined], ['longest', 45, 40, 10]]);
  });
  it('Verlauf zeigt das Gewicht nur, wenn es eines gibt; Satztext nennt es', () => {
    expect(metricsFor('Duration', false).map((m) => m.key)).toEqual(['longest']);
    expect(metricsFor('Duration', true).map((m) => m.key)).toEqual(['longest', 'maxWeight']);
    expect(describeSet(plank(40, 10), 'Duration')).toMatch(/^10 kg × 40/);
    expect(describeSet(plank(40), 'Duration')).not.toContain('kg');
  });
});

describe('Eingabe in der Einheit', () => {
  beforeEach(() => { setActivePinia(createPinia()); localStorage.clear(); });
  function start() {
    const app = useAppStore();
    app.user = { userId: 7, username: 'tester' } as typeof app.user;
    app.exercises = [{ id: 47, name: 'Plank', category: 'Gym', muscleGroup: 'Core', trackingType: 'Duration' }] as typeof app.exercises;
    app.history = [workout('2026-11-01T10:00:00', plank(60)), workout('2026-11-03T10:00:00', plank(40, 10))];
    app.addExercises([47]);
    return app;
  }

  it('Gewicht kommt vom letzten Mal, wird geloggt und bleibt beim nächsten Satz', () => {
    const app = start();
    app.logHold(47, 42);
    expect(app.session.sets[0]).toMatchObject({ time: 42, weight: 10 });
    expect(app.lastLogged!.pr).toBe(true); // 42 s > 40 s mit 10 kg, obwohl 60 s ohne Gewicht länger war
    expect(app.workoutBlocks[0]!.ghost.weight).toBe(10);
    app.setGhostValue(47, 'weight', 0);
    app.logHold(47, 50);
    expect(app.session.sets[1]).toMatchObject({ time: 50, weight: null });
    expect(app.lastLogged!.pr).toBe(false);
  });

  it('Satz bearbeiten: Gewicht ändern und entfernen', () => {
    const app = start();
    app.logHold(47, 30);
    app.editSessionSet(0);
    expect(app.setModal.weight).toBe(10);
    app.setModal.weight = 12.5;
    app.saveSet();
    expect(app.session.sets[0]).toMatchObject({ time: 30, weight: 12.5 });
    app.editSessionSet(0);
    app.setModal.weight = 0;
    app.saveSet();
    expect(app.session.sets[0]!.weight).toBeNull();
  });
});
