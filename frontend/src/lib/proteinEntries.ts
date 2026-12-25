// Eiweiß eines Tages als Liste: jede Mahlzeit ist ein eigener Eintrag mit Client-Id. So ergänzen sich zwei Geräte,
// statt sich die Tagessumme zu überschreiben. `DailyLog.proteinG` bleibt der Teil ohne Einzeleinträge (ältere App).
import type { ClientSynced } from './clientSync';
import { FOODS, type FoodPreset } from './nutrition';

export type FoodId = FoodPreset['id'];

export interface ProteinEntry extends ClientSynced {
  day: string;
  grams: number;
  /** Schnellwahl; null = eigene Gramm. */
  food?: FoodId | string | null;
  /** Uhrzeit "HH:mm"; null = nachgetragen. */
  time?: string | null;
}

export const MIN_GRAMS = 1;
export const MAX_GRAMS = 600;

/** Ganze Gramm im erlaubten Bereich, sonst null (nicht speichern). */
export const validGrams = (g: number | null | undefined): number | null => {
  if (g == null || !Number.isFinite(g)) return null;
  const n = Math.round(g);
  return n >= MIN_GRAMS && n <= MAX_GRAMS ? n : null;
};

/** Bekannte Schnellwahl (eine neuere App-Version kann weitere kennen). */
export const knownFood = (food: string | null | undefined): FoodId | null => FOODS.find((f) => f.id === food)?.id ?? null;

/** Sichtbare Einträge eines Tages, neueste zuerst; ohne Uhrzeit am Ende. */
export const entriesOn = (entries: readonly ProteinEntry[], day: string): ProteinEntry[] =>
  entries.filter((e) => e.day === day && e.pending !== 'delete').sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''));

/** Tagessumme: Einträge plus Tageswert ohne Einzeleinträge. */
export const proteinSum = (entries: readonly ProteinEntry[], base: number | null | undefined, day: string): number =>
  entriesOn(entries, day).reduce((sum, e) => sum + e.grams, base ?? 0);
