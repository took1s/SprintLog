// "Was trainieren wir?" -> Bewegungsfamilie -> Variante. Leitet Zonen aus exerciseMeta.ts ab.

import type { Exercise } from '../types';
import { EXERCISE_META, FAMILY_KEYS, metaFor, type Family, type Muscle } from './exerciseMeta';

export const ZONES = ['chest', 'back', 'legs', 'glutes', 'shoulders', 'arms', 'core', 'power', 'cardio', 'mobility', 'field'] as const;
export type Zone = (typeof ZONES)[number];
/** Familie in der Auswahl; 'own' sammelt eigene Übungen. */
export type FamilyKey = Family | 'own';

/** Der Hüftbeuger hat bewusst keine eigene Zone: Beinheben gehört zum Rumpf, nicht zu den Beinen. */
const MUSCLE_ZONE: Partial<Record<Muscle, Zone>> = {
  chest: 'chest', lats: 'back', upperBack: 'back', lowerBack: 'back', shoulders: 'shoulders', rearDelts: 'shoulders',
  biceps: 'arms', triceps: 'arms', forearms: 'arms', abs: 'core', obliques: 'core', glutes: 'glutes', abductors: 'glutes',
  quads: 'legs', hamstrings: 'legs', adductors: 'legs', calves: 'legs',
};
/** Hier sucht man nach der Art des Trainings, nicht nach dem Muskel. */
const FAMILY_ZONE: Partial<Record<Family, Zone>> = {
  powerLift: 'power', jump: 'power', throw: 'power', cardioMachine: 'cardio', cardioFree: 'cardio',
  run: 'field', sprint: 'field', agility: 'field', ballDrill: 'field',
  balance: 'mobility', hipMobility: 'mobility', legMobility: 'mobility', upperMobility: 'mobility',
};
/** Eigene Übungen, deren Gruppe kein Muskel ist. */
const GROUP_ZONE: Record<string, Zone> = { Mobility: 'mobility', Cardio: 'cardio', Explosive: 'power', Agility: 'field' };

type Classified = Parameters<typeof metaFor>[0];

export function zonesOf(exercise: Classified): Zone[] {
  const { family, primary } = metaFor(exercise);
  const special = family ? FAMILY_ZONE[family] : GROUP_ZONE[exercise.muscleGroup ?? ''];
  if (special) return [special];
  const found = new Set(primary.map((m) => MUSCLE_ZONE[m]));
  return ZONES.filter((z) => found.has(z));
}

export interface FamilyGroup { key: FamilyKey; items: Exercise[] }
export interface ZoneGroup { zone: Zone | null; families: FamilyGroup[] }

/**
 * Übungen nach Zone und Familie. Ohne gewählte Zone: alles. Jede Übung steht genau einmal da,
 * auch wenn sie zu mehreren gewählten Zonen passt (Dips: Brust und Arme) - unter der ersten.
 */
export function groupByZone(exercises: readonly Exercise[], selected: readonly Zone[], byName: (a: Exercise, b: Exercise) => number): ZoneGroup[] {
  const active = ZONES.filter((z) => !selected.length || selected.includes(z));
  const zones = new Map<Zone, Map<Family, Exercise[]>>();
  const own: Exercise[] = [];
  for (const e of exercises) {
    const mine = zonesOf(e);
    const { family } = metaFor(e);
    if (!family) {
      // Eigene Übung ohne erkennbare Zone nie verstecken
      if (!mine.length || mine.some((z) => active.includes(z))) own.push(e);
      continue;
    }
    const zone = active.find((z) => mine.includes(z));
    if (!zone) continue;
    if (!zones.has(zone)) zones.set(zone, new Map());
    const families = zones.get(zone)!;
    families.set(family, [...(families.get(family) ?? []), e]);
  }
  const order = (e: Exercise) => EXERCISE_META.get(e.id)?.order ?? 0;
  const groups: ZoneGroup[] = active.filter((z) => zones.has(z)).map((zone) => ({
    zone,
    families: FAMILY_KEYS.filter((k) => zones.get(zone)!.has(k)).map((key) => ({ key, items: zones.get(zone)!.get(key)!.sort((a, b) => order(a) - order(b)) })),
  }));
  return own.length ? [{ zone: null, families: [{ key: 'own', items: own.sort(byName) }] }, ...groups] : groups;
}
