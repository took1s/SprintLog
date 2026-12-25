// Schlaf: Nächte aus Uhr (Apple Health, Minuten) und Check-in (von Hand, Stunden) zusammenführen, Mittelwerte und Verlauf.
// Der Tag einer Nacht ist der Tag des Aufwachens. Fehlende Nächte zählen nicht als 0.

import { addDays, daysBetween, parseDay } from './routines';
import { weekdayOf } from './schedule';
import { localDay } from './wellness';

export interface SleepNight { day: string; hours: number }
type WatchDay = { day: string; sleepMinutes?: number | null };
type CheckInDay = { date: string; sleepHours?: number | null };

/** So wird der Uhr-Wert im Check-in vorbelegt (halbe Stunden). */
export const roundedWatchHours = (minutes: number): number => Math.round((minutes / 60) * 2) / 2;

/** Alle Nächte, älteste zuerst. Von Hand geändert schlägt die Uhr; nur übernommen (gerundet) bleibt der genaue Uhr-Wert. */
export function sleepNights(daily: readonly WatchDay[], checkIns: readonly CheckInDay[]): SleepNight[] {
  const watch = new Map(daily.filter((d) => (d.sleepMinutes ?? 0) > 0).map((d) => [d.day, d.sleepMinutes!]));
  const out = new Map([...watch].map(([day, min]) => [day, min / 60]));
  for (const c of checkIns) {
    const hours = c.sleepHours ?? 0;
    const min = watch.get(c.date);
    if (hours > 0 && (min == null || roundedWatchHours(min) !== hours)) out.set(c.date, hours);
  }
  return [...out].map(([day, hours]) => ({ day, hours })).sort((a, b) => a.day.localeCompare(b.day));
}

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** Nächte der letzten `days` Tage bis einschließlich heute (ohne `days`: alle). */
const within = (nights: readonly SleepNight[], today: string, days?: number) =>
  nights.filter((n) => n.day <= today && (days == null || n.day > addDays(today, -days)));

export type SleepRange = 'week' | 'month' | 'all';
export const SLEEP_RANGES: readonly SleepRange[] = ['week', 'month', 'all'];
const RANGE_DAYS = { week: 7, month: 30, all: undefined } as const;

export interface SleepAverage { avg: number | null; nights: number }
export function sleepAverage(nights: readonly SleepNight[], today: string, range: SleepRange): SleepAverage {
  const list = within(nights, today, RANGE_DAYS[range]);
  return { avg: mean(list.map((n) => n.hours)), nights: list.length };
}

export interface SleepBar { from: string; hours: number | null; nights: number }
export interface SleepSeries { unit: 'day' | 'week' | 'month'; bars: SleepBar[] }

const monday = (day: string) => addDays(day, -weekdayOf(parseDay(day)));
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const nextMonth = (day: string) => { const d = parseDay(day); return localDay(new Date(d.getFullYear(), d.getMonth() + 1, 1)); };

/** Balken: 7 bzw. 30 Nächte einzeln; "alle" als Wochenmittel, ab einem halben Jahr als Monatsmittel. */
export function sleepSeries(nights: readonly SleepNight[], today: string, range: SleepRange): SleepSeries {
  const list = within(nights, today, RANGE_DAYS[range]);
  const days = RANGE_DAYS[range];
  if (days) {
    const byDay = new Map(list.map((n) => [n.day, n.hours]));
    return { unit: 'day', bars: Array.from({ length: days }, (_, i) => {
      const from = addDays(today, i - days + 1);
      const hours = byDay.get(from) ?? null;
      return { from, hours, nights: hours == null ? 0 : 1 };
    }) };
  }
  if (!list.length) return { unit: 'week', bars: [] };
  const unit = daysBetween(list[0]!.day, today) > 182 ? 'month' : 'week';
  const start = unit === 'month' ? monthStart : monday;
  const groups = new Map<string, number[]>();
  for (const n of list) { const k = start(n.day); groups.set(k, [...(groups.get(k) ?? []), n.hours]); }
  const bars: SleepBar[] = [];
  for (let from = start(list[0]!.day); from <= today; from = unit === 'month' ? nextMonth(from) : addDays(from, 7)) {
    const g = groups.get(from) ?? [];
    bars.push({ from, hours: mean(g), nights: g.length });
  }
  return { unit, bars };
}

/** 7,4 h -> "7:24". */
export function formatHours(hours: number): string {
  const min = Math.round(hours * 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}
