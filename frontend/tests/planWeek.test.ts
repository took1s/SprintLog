// Woche im Bereich «План»: Inhalt der Tage und ehrlicher Umfang.
import { describe, expect, test } from 'vitest';
import { planWeek, weekProgress, type PlanWeekInput } from '../src/lib/planWeek';
import { programStatus } from '../src/lib/program';
import type { PlannedWorkout } from '../src/lib/planned';
import type { TrainingProgram, Workout } from '../src/types';

const FRIDAY = new Date(2026, 11, 25, 18, 0); // Woche 21.-27.12.
const ex = (sets: number, over = {}) => ({ exerciseId: 1, sets, repsMin: 5, repsMax: 5, trackingType: 'WeightReps', ...over });
const program = (over = {}) => ({
  id: 1, name: 'P', goal: 'Strength', weeks: 8, isActive: true, startedAt: new Date(2026, 11, 1).toISOString(),
  trainingDays: 0b0010101, matchDays: 0, teamDays: 0,
  days: [{ id: 11, name: 'A', position: 0, exercises: [ex(4), ex(4)] }, { id: 12, name: 'B', position: 1, exercises: [ex(4)] }, { id: 13, name: 'C', position: 2, exercises: [ex(3), ex(3)] }],
  ...over,
}) as unknown as TrainingProgram;
const set = (over = {}) => ({ exerciseId: 1, trackingType: 'WeightReps', weight: 60, reps: 5, ...over });
const workout = (day: number, n: number, over = {}) => ({ clientId: `w${day}`, date: new Date(2026, 11, day, 17).toISOString(), workoutType: 'Gym', sets: Array.from({ length: n }, () => set()), ...over }) as unknown as Workout;
const extra = (day: number, over = {}) => ({ clientId: `p${day}`, date: `2026-12-${day}`, title: 'Extra', category: 'Gym', status: 'planned', source: 'user', workoutClientId: null, exercises: [{ exerciseId: 1, sets: 2 }], ...over }) as unknown as PlannedWorkout;

function week(p: TrainingProgram | null, workouts: Workout[] = [], planned: PlannedWorkout[] = [], now = FRIDAY) {
  const replaced = new Set(planned.filter((x) => x.replacesPlan && x.status !== 'skipped').map((x) => x.date));
  const input: PlanWeekInput = { now, program: p, status: p ? programStatus(p, workouts, now, replaced) : null, workouts, planned, trackingType: () => 'WeightReps' };
  return planWeek(input);
}
const kinds = (d: { events: { kind: string }[] }) => d.events.map((e) => e.kind);

describe('Umfang', () => {
  test('gleiches Maß für Geplantes und Eingetragenes: Arbeitssätze ohne Aufwärmen', () => {
    const w = workout(21, 6, { programDayId: 11, sets: [set({ isWarmup: true }), ...Array.from({ length: 6 }, () => set())] });
    const [mo, tu, we, , fr] = week(program(), [w]);
    expect([mo!.sets, we!.sets, fr!.sets]).toEqual([6, 4, 6]);
    expect(tu).toMatchObject({ tone: 'rest', sets: null });
  });

  test('nichts schätzen, wo Sätze nichts sagen: Spiel, Mannschaft, langer Lauf', () => {
    const run = [{ id: 11, name: 'Run', position: 0, exercises: [ex(1, { trackingType: 'Duration', time: 2400, repsMin: null })] }];
    const d = week(program({ trainingDays: 0b0010000, matchDays: 0b1000000, teamDays: 0b0100000, days: run }));
    expect([d[4]!.sets, d[5]!.sets, d[6]!.sets]).toEqual([null, null, null]);
  });

  test('erledigt von geplant: Trainings und Zusatz-Einheiten, ohne Spiel und Mannschaft', () => {
    const p = program({ matchDays: 0b1000000, teamDays: 0b0000010 });
    expect(weekProgress(week(p))).toEqual({ done: 0, total: 3 });
    expect(weekProgress(week(p, [workout(21, 6, { programDayId: 11 }), workout(22, 0, { workoutType: 'Team' })], [extra(24)]))).toEqual({ done: 1, total: 4 });
    expect(weekProgress(week(null))).toEqual({ done: 0, total: 0 });
  });
});

describe('Tage', () => {
  test('ohne Plan, Neuling: sieben leere Tage', () => {
    expect(week(null).every((d) => !d.events.length && d.tone === 'rest')).toBe(true);
    expect(week(null).filter((d) => d.isToday).map((d) => d.day)).toEqual(['2026-12-25']);
  });

  test('vergangener Plan-Tag: eingetragen = erledigt, sonst verpasst; vor dem Start des Plans nichts', () => {
    const d = week(program(), [workout(21, 5)]);
    expect([d[0]!.tone, d[2]!.tone, d[4]!.tone]).toEqual(['done', 'missed', 'planned']);
    const fresh = week(program({ startedAt: new Date(2026, 11, 24, 9).toISOString() }));
    expect([kinds(fresh[0]!), kinds(fresh[2]!), kinds(fresh[4]!)]).toEqual([[], [], ['plan']]);
  });

  test('Spieltag: nur das Spiel, eingetragenes Spiel ersetzt den Termin', () => {
    const p = program({ matchDays: 0b1000000 });
    expect(week(p)[6]).toMatchObject({ tone: 'planned', mark: 'match', events: [{ kind: 'match', open: true }] });
    const sunday = new Date(2026, 11, 27, 20);
    expect(kinds(week(p, [workout(27, 0, { workoutType: 'Match' })], [], sunday)[6]!)).toEqual(['logged']);
  });

  test('zwei Termine: Plan-Tag und Mannschaft, Sätze nur vom Plan-Tag', () => {
    const d = week(program({ teamDays: 0b0010000 }))[4]!;
    expect(kinds(d)).toEqual(['plan', 'team']);
    expect(d.mark).toBe('team');
    expect(d.sets).toBe(6);
  });

  test('Plan-Tag und Zusatz-Einheit zählen zusammen, Ersatz verdrängt den Plan-Tag', () => {
    const both = week(program(), [], [extra(25)])[4]!;
    expect([kinds(both), both.sets]).toEqual([['plan', 'extra'], 8]);
    const instead = week(program(), [], [extra(25, { replacesPlan: true })])[4]!;
    expect([kinds(instead), instead.sets]).toEqual([['extra'], 2]);
    expect(kinds(week(program(), [], [extra(25, { status: 'skipped' })])[4]!)).toEqual(['plan']);
  });

  test('erledigte Zusatz-Einheit steht einmal da - als eingetragenes Training', () => {
    const d = week(null, [workout(24, 3)], [extra(24, { status: 'done', workoutClientId: 'w24' })])[3]!;
    expect(kinds(d)).toEqual(['logged']);
    expect(d.events[0]).toMatchObject({ item: { title: 'Extra' } });
  });

  test('heute frei trainiert: der Plan-Tag bleibt offen; Plan-Tag eingetragen: nicht noch einmal', () => {
    expect(kinds(week(program(), [workout(25, 3)])[4]!)).toEqual(['plan', 'logged']);
    expect(kinds(week(program(), [workout(25, 3, { programDayId: 13 })])[4]!)).toEqual(['logged']);
  });

  test('Plan ohne Wochentage: der nächste Tag ist heute dran, an anderen Tagen steht nichts Erfundenes', () => {
    const d = week(program({ trainingDays: 0 }));
    expect(d.map((x) => x.events.length)).toEqual([0, 0, 0, 0, 1, 0, 0]);
    expect(d[4]!.events[0]).toMatchObject({ kind: 'plan', day: { id: 11 } });
  });

  test('zwei Plan-Tage an drei Wochentagen: ab heute der Reihe nach', () => {
    const two = program({ trainingDays: 0b1110000, days: program().days.slice(0, 2) });
    const ids = (d: ReturnType<typeof week>) => d.flatMap((x) => x.events.map((e) => (e.kind === 'plan' ? e.day?.id : e.kind)));
    expect(ids(week(two))).toEqual([11, 12, 11]);
    expect(ids(week(two, [workout(25, 8, { programDayId: 11 })]))).toEqual(['logged', 12, 11]);
  });

  test('Tag vor dem Spiel: weniger Sätze, wie beim Start der Einheit', () => {
    const d = week(program({ matchDays: 0b0100000 }))[4]!;
    expect(d.events[0]).toMatchObject({ kind: 'plan', lighter: { label: 'MD-1', pct: 40 } });
    expect(d.sets).toBe(4); // 2 × round(3 × 0,6)
  });

  test('Mitternacht: Sonntag 23:59 ist noch diese Woche, eine Minute später die nächste', () => {
    expect(week(null, [], [], new Date(2026, 11, 27, 23, 59))[0]!.day).toBe('2026-12-21');
    expect(week(null, [], [], new Date(2026, 11, 28, 0, 0))[0]!.day).toBe('2026-12-28');
  });
});
