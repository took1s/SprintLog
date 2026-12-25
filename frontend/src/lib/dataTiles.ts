// «Данные»: was auf den Kacheln steht. Nur Auswahl aus vorhandenen Werten - gerechnet wird in analytics.ts, sleep.ts usw.
import { dateKey, type ExerciseRecord, type WeekBucket } from './analytics';
import { TEST_IDS, history, type TestId, type TestResult } from './fitnessTests';
import type { Workout } from '../types';

/** Wochen als Balken: Volumen; wer nur läuft oder spielt, hat keins - dann Einheiten statt lauter Nullen. */
export function weekBars(weeks: readonly WeekBucket[]): { metric: 'volume' | 'sessions'; current: number; bars: number[] } {
  const metric = weeks.some((w) => w.volume > 0) || !weeks.some((w) => w.sessions > 0) ? 'volume' : 'sessions';
  const values = weeks.map((w) => w[metric]);
  const max = Math.max(...values, 0);
  return { metric, current: values[values.length - 1] ?? 0, bars: values.map((v) => (max ? v / max : 0)) };
}

/** Wann der angezeigte Rekord (recordHeadline) aufgestellt wurde. */
export const recordDate = (r: ExerciseRecord): string | null =>
  (r.minAssist || (r.trackingType === 'Duration' ? r.longest : r.maxWeight) || r.topSpeed || r.longest || r.maxDistance)?.date ?? r.lastDate;

/** Der jüngste Rekord. Übungen mit nur einer Einheit zählen erst, wenn es nichts anderes gibt: der erste Versuch ist kein Fortschritt. */
export function latestRecord<T extends ExerciseRecord>(list: readonly T[]): T | null {
  const time = (r: T) => new Date(recordDate(r) ?? 0).getTime();
  const repeated = list.filter((r) => r.sessions > 1);
  return [...(repeated.length ? repeated : list)].sort((a, b) => time(b) - time(a) || b.sessions - a.sessions)[0] ?? null;
}

/** Einheiten im laufenden Monat, aufsummiert je Tag bis heute: der letzte Wert ist die Zahl des Monats. */
export function monthRunning(workouts: readonly Pick<Workout, 'date'>[], now: Date): number[] {
  const month = dateKey(now).slice(0, 7);
  const perDay = Array.from({ length: now.getDate() }, () => 0);
  for (const w of workouts) {
    const key = dateKey(w.date);
    const day = Number(key.slice(8));
    if (key.startsWith(month) && day <= perDay.length) perDay[day - 1]! += 1;
  }
  let sum = 0;
  return perDay.map((n) => (sum += n));
}

/** Zuletzt gemachter Test mit Verlauf; am selben Tag zuerst der 30-m-Sprint, dann die Reihenfolge der Testliste. */
export function latestTest(results: readonly TestResult[]): { id: TestId; value: number; day: string; values: number[] } | null {
  const order: TestId[] = ['sprint30', ...TEST_IDS.filter((id) => id !== 'sprint30')];
  let out: { id: TestId; value: number; day: string; values: number[] } | null = null;
  for (const id of order) {
    const { list, last } = history(results, id);
    if (last && (!out || last.day > out.day)) out = { id, value: last.value, day: last.day, values: list.map((r) => r.value) };
  }
  return out;
}
