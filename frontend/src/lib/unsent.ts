// Was auf diesem Gerät noch nicht beim Server ist. Quelle ist der Speicher, nicht die Stores: Läuft die Sitzung schon beim
// Start ab, haben die Stores noch nichts geladen.
import type { Exercise } from '../types';
import { isLocalExerciseId } from './offlineExercises';
import { readJson, remove, writeJson, type UserKeys } from './storage';

const pending = (x: unknown): boolean => !!(x as { pending?: unknown } | null)?.pending;

/** Listen, von denen beim Abmelden nur das Ausstehende auf dem Gerät bleibt. */
const LISTS = {
  routines: pending,
  planned: pending,
  goals: pending,
  wellness: pending,
  fitnessTests: pending,
  daily: pending,
  protein: pending,
  exercises: (x: unknown) => isLocalExerciseId((x as Exercise).id), // offline angelegt - Einheiten in der Warteschlange brauchen sie
} satisfies Partial<Record<keyof UserKeys, (x: unknown) => boolean>>;

const list = (key: string): unknown[] => { const v = readJson<unknown>(key); return Array.isArray(v) ? v : []; };

/** Abmelden: Kopien vom Gerät nehmen (geteilte Geräte), nicht Gesendetes für dieses Konto behalten. */
export function keepOnlyUnsent(k: UserKeys): void {
  for (const [name, unsent] of Object.entries(LISTS) as [keyof typeof LISTS, (x: unknown) => boolean][]) {
    const rest = list(k[name]).filter(unsent);
    if (rest.length) writeJson(k[name], rest);
    else remove(k[name]);
  }
  for (const key of [k.athlete, k.sport]) if (!pending(readJson(key))) remove(key);
}

/** Anzahl nicht gesendeter Änderungen (Einheiten, Routinen, Ziele, Tageswerte ...) - für die Warnung beim Abmelden. */
export function countUnsent(k: UserKeys): number {
  const lists = (Object.keys(LISTS) as (keyof typeof LISTS)[]).reduce((n, name) => n + list(k[name]).filter(LISTS[name]).length, 0);
  const maps = [k.favoritesPending, k.schedulePending].reduce((n, key) => n + Object.keys(readJson<object>(key, {})).length, 0);
  const consents = readJson<{ pendingHealth?: boolean; pendingAiOff?: boolean }>(k.consents, {});
  return list(k.queue).length + lists + maps + (consents.pendingHealth || consents.pendingAiOff ? 1 : 0) + [k.athlete, k.sport].filter((key) => pending(readJson(key))).length;
}
