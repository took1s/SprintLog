// Bereitschaft von heute: Fragebogen (4 Werte) + Schlafstunden, verglichen mit dem, was für diese Person normal ist.
// Alles einfache Regeln, damit die Karte den Grund nennen kann. Keine Medizin.

import { addDays } from './routines';
import type { SleepNight } from './sleep';
import { readinessLevel, WELLNESS_FIELDS, type ReadinessLevel, type WellnessEntry, type WellnessField } from './wellness';

/** Vergleichszeitraum für die eigene Norm (Tage vor dem betrachteten Tag). */
const NORM_DAYS = 28;
/** So viele Check-ins braucht die eigene Norm, vorher gelten feste Grenzen. */
export const NORM_MIN = 7;
const SLEEP_MIN_NIGHTS = 5;
/** Ohne eigene Daten 8 h; die eigene Norm zählt nur zwischen 7 und 9 h (dauerhaft 5 h ist nicht "genug"). */
const DEFAULT_SLEEP = 8;

export type ReadinessReason =
  | { key: 'hours'; hours: number; need: number }
  | { key: 'fields'; fields: WellnessField[]; versus: 'norm' | 'scale' };

export interface Readiness {
  value: number;
  level: ReadinessLevel;
  /** Übliche Bereitschaft (Median der letzten 4 Wochen) oder null, solange zu wenig Check-ins da sind. */
  norm: number | null;
  /** Check-ins, die in die Norm eingehen. */
  normDays: number;
  reasons: ReadinessReason[];
}

/** Alles auf 3 = so wie die alte Anfrage vorbelegt war. Gespeicherte Tage damit sagen nichts über die Norm. */
export const isUntouched = (e: Pick<WellnessEntry, WellnessField>): boolean => WELLNESS_FIELDS.every((f) => e[f] === 3);

const valid = (e: WellnessEntry) => WELLNESS_FIELDS.every((f) => e[f] >= 1 && e[f] <= 5);
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: readonly number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** Schlafbedarf an einem Tag: Mittel der Nächte davor, begrenzt auf 7-9 h. */
export function sleepNeed(nights: readonly SleepNight[], day: string): number {
  const from = addDays(day, -NORM_DAYS);
  const before = nights.filter((n) => n.day >= from && n.day < day);
  return before.length < SLEEP_MIN_NIGHTS ? DEFAULT_SLEEP : Math.min(9, Math.max(7, mean(before.map((n) => n.hours))));
}

/** 0-100 %: vier Antworten und (falls bekannt) die Stunden, alle gleich gewichtet. Pro fehlender Stunde 25 Punkte im Schlaf-Teil. */
function score(e: WellnessEntry, hours: number | null, need: number): number | null {
  if (!valid(e)) return null;
  const parts = WELLNESS_FIELDS.map((f) => ((e[f] - 1) / 4) * 100);
  if (hours != null) parts.push(Math.min(100, Math.max(0, 100 - (need - hours) * 25)));
  return Math.round(mean(parts));
}

/** Bewertung je Tag mit derselben Formel - für Verlauf und Wochenmittel. */
export function readinessScorer(nights: readonly SleepNight[]): (e: WellnessEntry) => number | null {
  const byDay = new Map(nights.map((n) => [n.day, n.hours]));
  return (e) => score(e, byDay.get(e.date) ?? null, sleepNeed(nights, e.date));
}

function levelFor(value: number, norm: number | null): ReadinessLevel {
  if (norm == null) return readinessLevel(value)!;
  const delta = value - norm;
  if (value < 30 || (value < 60 && delta <= -15)) return 'low';
  if ((value >= 70 && delta > -15) || (value >= 55 && delta >= 10)) return 'good';
  return 'ok';
}

export function assessReadiness(entries: readonly WellnessEntry[], nights: readonly SleepNight[], day: string): Readiness | null {
  const entry = entries.find((e) => e.date === day);
  const rate = readinessScorer(nights);
  const value = entry ? rate(entry) : null;
  if (!entry || value == null) return null;

  const from = addDays(day, -NORM_DAYS);
  const before = entries.filter((e) => e.date >= from && e.date < day && valid(e) && !isUntouched(e));
  const hasNorm = before.length >= NORM_MIN;
  const norm = hasNorm ? Math.round(median(before.map((e) => rate(e)!))) : null;

  const reasons: ReadinessReason[] = [];
  const need = sleepNeed(nights, day);
  const hours = nights.find((n) => n.day === day)?.hours ?? null;
  if (hours != null && need - hours >= 0.75) reasons.push({ key: 'hours', hours, need });
  const fields = WELLNESS_FIELDS.filter((f) => (hasNorm ? mean(before.map((e) => e[f])) - entry[f] >= 1 : entry[f] <= 2));
  if (fields.length) reasons.push({ key: 'fields', fields, versus: hasNorm ? 'norm' : 'scale' });

  let level = levelFor(value, norm);
  // Zwei Stunden zu wenig: gute Laune macht daraus keinen Tag für harte Einheiten
  if (level === 'good' && hours != null && need - hours >= 2) level = 'ok';
  return { value, level, norm, normDays: before.length, reasons };
}
