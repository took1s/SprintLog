// "So geht's" für die 30 häufigsten Übungen: Vorbereitung, Bewegung, häufige Fehler, was man spüren soll, erstes Gewicht.
// Die Texte liegen je Sprache in howto.{en,de,ru}.ts. Alle übrigen Übungen behalten die kurzen Hinweise aus technique.ts.
// Grundlage: free-exercise-db (Unlicense, nur Texte, keine Fotos), gekürzt, umgeschrieben und mit weiteren Anleitungen verglichen.

import { locale, type Locale } from '.';
import { howtoEn } from './howto.en';
import { howtoDe } from './howto.de';
import { howtoRu } from './howto.ru';

export interface HowTo {
  setup: string[];
  move: string[];
  /** Fehler und Korrektur in einem Eintrag: "Was falsch ist. Was du stattdessen tust." */
  mistakes: string[];
  feel: string;
  /** Womit man beim ersten Mal anfängt */
  start: string;
}

export const HOWTO: Record<Locale, Record<number, HowTo>> = { en: howtoEn, de: howtoDe, ru: howtoRu };

/** Gleiche Ausführung unter anderem Namen: Übung -> Übung mit dem Text. */
export const HOWTO_SAME: Record<number, number> = { 15: 13, 31: 26, 23: 44, 124: 4 };

/** Anleitung in der aktuellen Sprache. Eigene Übungen haben keine, auch wenn die ID zufällig passt. */
export function howtoFor(ex: { id?: number; isCustom?: boolean } | null | undefined): HowTo | null {
  if (!ex?.id || ex.isCustom) return null;
  return HOWTO[locale.value][HOWTO_SAME[ex.id] ?? ex.id] ?? null;
}
