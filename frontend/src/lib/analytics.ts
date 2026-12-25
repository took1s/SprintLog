// Reine Funktionen für Kennzahlen und Auswertungen.
// Kein DOM, kein Vue, kein Netzwerk -> mit Vitest unit-testbar.

import type { TrackingType as TrackingTypeValue, Workout, WorkoutSet } from '../types';

export const TrackingType = Object.freeze({
  WeightReps: 'WeightReps',
  DistanceTime: 'DistanceTime',
  Duration: 'Duration',
  Cardio: 'Cardio',
} as const satisfies Record<string, TrackingTypeValue>);

const DAY_MS = 24 * 60 * 60 * 1000;

type MaybeSet = WorkoutSet | null | undefined;
type DateInput = Date | string | number;

// ---------- Basis-Metriken ----------

/** Tracking-Typ eines Satzes. Ältere Daten haben keinen Typ -> aus den Werten ableiten. */
export function trackingOf(set: MaybeSet): TrackingTypeValue {
  if (set?.trackingType) return set.trackingType;
  if ((set?.weight ?? 0) > 0 || (set?.reps ?? 0) > 0) return TrackingType.WeightReps;
  if ((set?.distance ?? 0) > 0) return TrackingType.DistanceTime;
  if ((set?.time ?? 0) > 0) return TrackingType.Duration;
  return TrackingType.WeightReps;
}

/** Geschätztes 1-Rep-Max nach Epley. Über 12 Wiederholungen wird die Formel zu ungenau -> 0 (keine Schätzung). */
export function epley1RM(weight: number | null | undefined, reps: number | null | undefined): number {
  if (!(weight! > 0) || !(reps! > 0)) return 0;
  if (reps === 1) return round1(weight!);
  if (reps! > 12) return 0;
  return round1(weight! * (1 + reps! / 30));
}

/** Arbeitssatz = kein Aufwärmsatz. Nur Arbeitssätze zählen für Rekorde, Volumen und Verläufe. */
export const isWorkingSet = (set: MaybeSet): boolean => !set?.isWarmup;

/** Bewegtes Gewicht. Unterstützte Maschine: 0 (das Gewicht hilft, es wird nicht bewegt); einseitig: beide Seiten. */
export const setVolume = (set: MaybeSet): number =>
  isWorkingSet(set) && !set?.isAssisted && (set?.weight ?? 0) > 0 && (set?.reps ?? 0) > 0 ? set!.weight! * set!.reps! * (set!.perSide ? 2 : 1) : 0;

/** Unterstützte Maschine (Gravitron): eingetragenes Gewicht ist Hilfe - weniger ist besser. */
export const isAssistedSet = (set: MaybeSet): boolean => !!set?.isAssisted;

/** Trainingslast nach Foster: Session-RPE × Dauer in Minuten (Arbitrary Units). */
export const sessionLoad = (workout: Pick<Workout, 'sessionRpe' | 'durationSeconds'> | null | undefined): number =>
  (workout?.sessionRpe ?? 0) > 0 && (workout?.durationSeconds ?? 0) > 0
    ? Math.round(workout!.sessionRpe! * (workout!.durationSeconds! / 60))
    : 0;

/** Geschwindigkeit in m/s. */
export const setSpeed = (set: Pick<WorkoutSet, 'distance' | 'time'> | null | undefined): number =>
  (set?.distance ?? 0) > 0 && (set?.time ?? 0) > 0 ? set!.distance! / set!.time! : 0;

export const msToKmh = (ms: number): number => ms * 3.6;

export interface TrainingZone { key: string; name: string; color: string }

/** Trainingszone nach Wiederholungsbereich. */
export function trainingZone(reps: number | null | undefined): TrainingZone {
  if (!(reps! > 0)) return { key: 'none', name: 'Awaiting metrics', color: 'text-slate-500' };
  if (reps! <= 5) return { key: 'strength', name: 'Strength / Power', color: 'text-red-400' };
  if (reps! <= 12) return { key: 'hypertrophy', name: 'Hypertrophy', color: 'text-accent' };
  return { key: 'endurance', name: 'Endurance', color: 'text-emerald-400' };
}

/** Rundet auf das nächste Vielfache von step (z. B. 2.5 kg Scheiben). */
export const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Eindeutiger Schlüssel einer Übung - ID bevorzugt, Name als Fallback für Altdaten. */
export const exerciseKey = (set: MaybeSet): string =>
  set?.exerciseId ? `id:${set.exerciseId}` : `name:${set?.exerciseName ?? set?.name ?? '?'}`;

// ---------- Datum ----------

/** Lokales Datum als YYYY-MM-DD (nicht UTC - ein Training um 23:30 gehört zum selben Tag). */
export function dateKey(input: DateInput): string {
  const d = input instanceof Date ? input : new Date(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Montag 00:00 (lokal) der Woche - ISO-Woche, wie in Deutschland üblich. */
export function startOfWeek(input: DateInput): Date {
  const d = new Date(input instanceof Date ? input.getTime() : input);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() + 6) % 7; // So=0 -> 6, Mo=1 -> 0
  d.setDate(d.getDate() - diff);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

const time = (input: DateInput) => new Date(input).getTime();

// ---------- Einheiten ----------

export interface WorkoutSummary {
  sets: number;
  workingSets: number;
  warmups: number;
  load: number;
  exercises: number;
  volume: number;
  distance: number;
  durationWork: number;
  /** Minuten auf Ausdauergeräten. */
  cardioMinutes: number;
}

/** Kennzahlen einer Einheit. */
export function summarizeWorkout(workout: Partial<Pick<Workout, 'sets' | 'sessionRpe' | 'durationSeconds'>> | null | undefined): WorkoutSummary {
  const sets = workout?.sets ?? [];
  let volume = 0;
  let distance = 0;
  let durationWork = 0;
  let cardioSeconds = 0;
  const exercises = new Set<string>();

  let warmups = 0;
  for (const s of sets) {
    exercises.add(exerciseKey(s));
    if (!isWorkingSet(s)) { warmups += 1; continue; }
    volume += setVolume(s);
    const type = trackingOf(s);
    if (type === TrackingType.DistanceTime && (s.distance ?? 0) > 0) distance += s.distance!;
    if (type === TrackingType.Duration && (s.time ?? 0) > 0) durationWork += s.time! * (s.perSide ? 2 : 1);
    if (type === TrackingType.Cardio && (s.time ?? 0) > 0) cardioSeconds += s.time!;
  }

  return {
    sets: sets.length,
    workingSets: sets.length - warmups,
    warmups,
    load: sessionLoad(workout as Workout),
    exercises: exercises.size,
    volume: round1(volume),
    distance: round1(distance),
    durationWork: round1(durationWork),
    cardioMinutes: Math.round(cardioSeconds / 60),
  };
}

/** Sortiert Einheiten aufsteigend nach Datum (für chronologische Auswertungen). */
const chronological = <T extends Pick<Workout, 'date' | 'id'>>(workouts: readonly T[] | null | undefined): T[] =>
  [...(workouts ?? [])].sort((a, b) => time(a.date) - time(b.date) || (a.id ?? 0) - (b.id ?? 0));

export type IndexedSet = WorkoutSet & { index: number };
export interface SetGroup { key: string; exerciseId: number | null; name: string | undefined; trackingType: TrackingTypeValue; sets: IndexedSet[] }

/** Gruppiert die Sätze einer Einheit nach Übung (Reihenfolge des ersten Auftretens bleibt erhalten). */
export function groupSetsByExercise(sets: readonly WorkoutSet[] | null | undefined): SetGroup[] {
  const groups: SetGroup[] = [];
  const index = new Map<string, number>();
  (sets ?? []).forEach((set, i) => {
    const key = exerciseKey(set);
    if (!index.has(key)) {
      index.set(key, groups.length);
      groups.push({ key, exerciseId: set.exerciseId ?? null, name: set.exerciseName ?? set.name, trackingType: trackingOf(set), sets: [] });
    }
    groups[index.get(key)!].sets.push({ ...set, index: i });
  });
  return groups;
}

// ---------- Rekorde ----------

export interface RecordValue { value: number; date: string }
export type RecordField = 'maxWeight' | 'maxE1RM' | 'maxVolume' | 'topSpeed' | 'maxDistance' | 'longest' | 'maxPower';

export interface ExerciseRecord extends Record<RecordField, RecordValue | null> {
  key: string;
  exerciseId: number | null;
  name: string | undefined;
  trackingType: TrackingTypeValue;
  lastDate: string | null;
  sessions: number;
  isAssisted: boolean;
  perSide: boolean;
  /** Unterstützte Maschine: geringste Hilfe (kg) mit den Wiederholungen dazu - weniger ist besser. */
  minAssist: (RecordValue & { reps: number }) | null;
  /** Halte-Übungen: längste Zeit je Zusatzgewicht (0 = ohne), leichteste zuerst. 40 s mit 10 kg sind kein Rückschritt gegen 60 s ohne. */
  holds: HoldRecord[];
}

export interface HoldRecord extends RecordValue { weight: number }

/** Zusatzgewicht eines Halte-Satzes (kg); leer, 0 oder Unsinn = ohne Gewicht. */
export const holdWeight = (set: Pick<WorkoutSet, 'weight'> | null | undefined): number => ((set?.weight ?? 0) > 0 ? round2(set!.weight!) : 0);

/** Bestzeit mit genau diesem Gewicht (0 = noch nie gehalten). */
export const bestHold = (record: Pick<ExerciseRecord, 'holds'> | null | undefined, weight: number | null | undefined): number =>
  record?.holds.find((h) => h.weight === holdWeight({ weight }))?.value ?? 0;

function emptyRecord(set: WorkoutSet): ExerciseRecord {
  return {
    key: exerciseKey(set),
    exerciseId: set.exerciseId ?? null,
    name: set.exerciseName ?? set.name,
    trackingType: trackingOf(set),
    maxWeight: null,
    maxE1RM: null,
    maxVolume: null,
    topSpeed: null,    // m/s
    maxDistance: null,
    longest: null,     // Sekunden (Duration, Cardio)
    maxPower: null,    // Watt (Cardio)
    lastDate: null,
    sessions: 0,
    isAssisted: !!set.isAssisted,
    perSide: !!set.perSide,
    minAssist: null,
    holds: [],
  };
}

/** Mehr Wdh. bei gleicher Hilfe oder weniger Hilfe (mindestens so viele Wdh. wie beim Bestwert, sonst zählt es nicht). */
export const betterAssist = (current: { value: number; reps: number } | null, weight: number, reps: number): boolean =>
  reps > 0 && (current === null || weight < current.value - 1e-9 && reps >= current.reps || Math.abs(weight - current.value) < 1e-9 && reps > current.reps);

/** Rekord-Schlüssel: Übung, bei studioabhängigen Übungen zusätzlich das Studio. */
export type RecordKeyOf = (set: WorkoutSet, workout: Workout) => string;

const better = (current: RecordValue | null, value: number) => value > 0 && (current === null || value > current.value);

/** Bestwerte pro Übung über die gesamte Historie (exerciseKey -> Record). */
export function computeRecords(workouts: readonly Workout[] | null | undefined, keyOf: RecordKeyOf = (s) => exerciseKey(s)): Map<string, ExerciseRecord> {
  const records = new Map<string, ExerciseRecord>();
  for (const w of chronological(workouts)) {
    const seenInWorkout = new Set<string>();
    for (const s of w.sets ?? []) {
      if (!isWorkingSet(s)) continue;
      const key = keyOf(s, w);
      if (!records.has(key)) records.set(key, emptyRecord(s));
      const r = records.get(key)!;
      if (!seenInWorkout.has(key)) {
        r.sessions += 1;
        seenInWorkout.add(key);
      }
      r.lastDate = w.date;
      r.isAssisted ||= !!s.isAssisted;
      r.perSide ||= !!s.perSide;

      const type = trackingOf(s);
      const assisted = !!s.isAssisted;
      if (assisted && betterAssist(r.minAssist, s.weight ?? 0, s.reps ?? 0)) r.minAssist = { value: round2(s.weight ?? 0), reps: s.reps ?? 0, date: w.date };
      const candidates: Record<RecordField, number> = {
        // Unterstützt: mehr Gewicht = mehr Hilfe = kein Rekord
        maxWeight: assisted ? 0 : s.weight ?? 0,
        maxE1RM: assisted ? 0 : epley1RM(s.weight, s.reps),
        maxVolume: setVolume(s),
        topSpeed: setSpeed(s),
        maxDistance: type === TrackingType.DistanceTime || type === TrackingType.Cardio ? s.distance ?? 0 : 0,
        longest: type === TrackingType.Duration || type === TrackingType.Cardio ? s.time ?? 0 : 0,
        maxPower: type === TrackingType.Cardio ? s.power ?? 0 : 0,
      };
      for (const [field, value] of Object.entries(candidates) as [RecordField, number][]) {
        if (better(r[field], value)) r[field] = { value: round2(value), date: w.date };
      }
      if (type === TrackingType.Duration && (s.time ?? 0) > 0) {
        const weight = holdWeight(s);
        const same = r.holds.find((h) => h.weight === weight);
        if (!same) { r.holds.push({ weight, value: round2(s.time!), date: w.date }); r.holds.sort((a, b) => a.weight - b.weight); }
        else if (s.time! > same.value) { same.value = round2(s.time!); same.date = w.date; }
      }
    }
  }
  return records;
}

type PrField = 'maxWeight' | 'maxVolume' | 'topSpeed' | 'maxDistance' | 'longest' | 'minAssist';
export type BadgeTone = 'gold' | 'orange' | 'green';
export interface PrBadge { field: PrField; label: string; icon: string; tone: BadgeTone }
export interface PrEvent extends PrBadge { key: string; date: string; name: string | undefined; value: number; previous: number; /** Halte-Übung mit Zusatzgewicht (kg). */ weight?: number }

const PR_BADGES: Record<PrField, Omit<PrBadge, 'field'>> = {
  maxWeight: { label: 'MAX WT', icon: '👑', tone: 'gold' },
  maxVolume: { label: 'MAX VOL', icon: '🔥', tone: 'orange' },
  topSpeed: { label: 'TOP SPD', icon: '⚡', tone: 'green' },
  maxDistance: { label: 'MAX DIST', icon: '👑', tone: 'gold' },
  longest: { label: 'LONGEST', icon: '⏱', tone: 'green' },
  minAssist: { label: 'LESS ASSIST', icon: '👑', tone: 'gold' },
};

/**
 * Erkennt historische Rekorde: ein Satz bekommt ein Badge, wenn er zum Zeitpunkt des Trainings
 * den bisherigen Bestwert übertroffen hat. Der allererste Satz einer Übung zählt nicht (kein Vergleich).
 * Halte-Übungen vergleichen nur Sätze mit demselben Zusatzgewicht.
 * Unterstützte Maschinen: Rekord = weniger Hilfe bei mindestens gleich vielen Wdh. (nicht mehr Gewicht).
 * badges: Schlüssel `${workoutKey}#${setIndex}` -> Liste von Badges; events: alle PR-Ereignisse, neueste zuerst.
 */
export function detectPRs(workouts: readonly Workout[] | null | undefined, keyOf: RecordKeyOf = (s) => exerciseKey(s)): { badges: Map<string, PrBadge[]>; events: PrEvent[] } {
  const best = new Map<string, { values: Record<Exclude<PrField, 'minAssist'>, number>; assist: { value: number; reps: number } | null }>();
  const badges = new Map<string, PrBadge[]>();
  const events: PrEvent[] = [];
  const award = (wKey: string, index: number, field: PrField, ev: Omit<PrEvent, keyof PrBadge>) => {
    const badge: PrBadge = { field, ...PR_BADGES[field] };
    const list = badges.get(`${wKey}#${index}`) ?? [];
    list.push(badge);
    badges.set(`${wKey}#${index}`, list);
    events.push({ ...badge, ...ev });
  };

  for (const w of chronological(workouts)) {
    const wKey = workoutKey(w);
    (w.sets ?? []).forEach((s, index) => {
      if (!isWorkingSet(s)) return;
      const key = keyOf(s, w);
      const type = trackingOf(s);
      const assisted = !!s.isAssisted;
      const hold = type === TrackingType.Duration ? holdWeight(s) : null;
      const bestKey = hold != null ? `${key}|${hold}kg` : key;
      const values: Record<Exclude<PrField, 'minAssist'>, number> = {
        maxWeight: assisted || hold != null ? 0 : s.weight ?? 0,
        maxVolume: setVolume(s),
        topSpeed: setSpeed(s),
        maxDistance: type === TrackingType.DistanceTime || type === TrackingType.Cardio ? s.distance ?? 0 : 0,
        longest: type === TrackingType.Duration || type === TrackingType.Cardio ? s.time ?? 0 : 0,
      };
      const assist = assisted && (s.reps ?? 0) > 0 ? { value: s.weight ?? 0, reps: s.reps ?? 0 } : null;
      const previous = best.get(bestKey);
      if (!previous) {
        best.set(bestKey, { values: { ...values }, assist });
        return;
      }
      const name = s.exerciseName ?? s.name;
      for (const [field, value] of Object.entries(values) as [Exclude<PrField, 'minAssist'>, number][]) {
        if (value > 0 && value > (previous.values[field] ?? 0) + 1e-9) {
          if ((previous.values[field] ?? 0) > 0) award(wKey, index, field, { key, date: w.date, name, value: round2(value), previous: round2(previous.values[field]), ...(hold ? { weight: hold } : {}) });
          previous.values[field] = value;
        }
      }
      if (assist && betterAssist(previous.assist, assist.value, assist.reps)) {
        if (previous.assist) award(wKey, index, 'minAssist', { key, date: w.date, name, value: round2(assist.value), previous: round2(previous.assist.value) });
        previous.assist = assist;
      }
    });
  }

  events.reverse();
  return { badges, events };
}

/** Stabiler Schlüssel einer Einheit (Server-ID oder Client-ID bei noch nicht synchronisierten). */
export const workoutKey = (w: Pick<Workout, 'id' | 'clientId' | 'date'> | null | undefined): string =>
  w?.id ? `w:${w.id}` : `c:${w?.clientId ?? w?.date}`;

// ---------- Zeitreihen ----------

export const ChartMetric = Object.freeze({
  MaxWeight: 'maxWeight',
  E1RM: 'e1rm',
  Volume: 'volume',
  TopSpeed: 'topSpeed',
  BestTime: 'bestTime',
  Distance: 'distance',
  Longest: 'longest',
  MaxReps: 'maxReps',
  TotalReps: 'totalReps',
  MinAssist: 'minAssist',
  CardioMinutes: 'cardioMinutes',
  CardioKm: 'cardioKm',
  AvgSpeed: 'avgSpeed',
  AvgPower: 'avgPower',
} as const);
export type ChartMetricValue = (typeof ChartMetric)[keyof typeof ChartMetric];

export interface MetricOption { key: ChartMetricValue; label: string; unit: string; lowerIsBetter?: boolean }

/**
 * Kennzahlen für den Verlauf. Ohne Zusatzgewicht (Klimmzüge, Liegestütze) sind Gewicht, 1RM und Volumen immer 0 -
 * dort zählen die Wiederholungen.
 */
export function metricsFor(trackingType: TrackingTypeValue | null | undefined, hasWeight = true, assisted = false): MetricOption[] {
  switch (trackingType) {
    case TrackingType.Cardio:
      return [
        { key: ChartMetric.CardioMinutes, label: 'Duration', unit: 'min' },
        { key: ChartMetric.CardioKm, label: 'Distance', unit: 'km' },
        { key: ChartMetric.AvgSpeed, label: 'Avg speed', unit: 'km/h' },
        { key: ChartMetric.AvgPower, label: 'Avg power', unit: 'W' },
      ];
    case TrackingType.DistanceTime:
      return [
        { key: ChartMetric.TopSpeed, label: 'Top speed', unit: 'km/h' },
        { key: ChartMetric.BestTime, label: 'Best time', unit: 's', lowerIsBetter: true },
        { key: ChartMetric.Distance, label: 'Total distance', unit: 'm' },
      ];
    case TrackingType.Duration:
      return [{ key: ChartMetric.Longest, label: 'Longest', unit: 's' }, ...(hasWeight ? [{ key: ChartMetric.MaxWeight, label: 'Max weight', unit: 'kg' }] : [])];
    default:
      // Unterstützte Maschine: Fortschritt = weniger Hilfe; dazu die Wiederholungen
      if (assisted) {
        return [
          { key: ChartMetric.MinAssist, label: 'Assistance', unit: 'kg', lowerIsBetter: true },
          { key: ChartMetric.MaxReps, label: 'Max reps', unit: 'reps' },
        ];
      }
      if (!hasWeight) {
        return [
          { key: ChartMetric.MaxReps, label: 'Max reps', unit: 'reps' },
          { key: ChartMetric.TotalReps, label: 'Total reps', unit: 'reps' },
        ];
      }
      return [
        { key: ChartMetric.MaxWeight, label: 'Max weight', unit: 'kg' },
        { key: ChartMetric.E1RM, label: 'Est. 1RM', unit: 'kg' },
        { key: ChartMetric.Volume, label: 'Volume', unit: 'kg' },
        { key: ChartMetric.MaxReps, label: 'Max reps', unit: 'reps' },
      ];
  }
}

export interface SeriesPoint { date: string; value: number }

/** Hat eine Einheit einen Wert für diese Kennzahl? (Unterstützung: 0 kg ist ein Wert, -1 heißt "nichts".) */
export const hasMetricValue = (metric: ChartMetricValue | string, value: number): boolean => (metric === ChartMetric.MinAssist ? value >= 0 : value > 0);

/** Wert einer Kennzahl für die Arbeitssätze einer Übung in einer Einheit (0 = nichts Messbares). */
export function metricValue(sets: readonly WorkoutSet[], metric: ChartMetricValue | string): number {
  if (sets.length === 0) return metric === ChartMetric.MinAssist ? -1 : 0;
  switch (metric) {
    case ChartMetric.MaxWeight: return round2(Math.max(...sets.map((s) => s.weight ?? 0)));
    case ChartMetric.E1RM: return round2(Math.max(...sets.map((s) => epley1RM(s.weight, s.reps))));
    case ChartMetric.Volume: return round2(sets.reduce((sum, s) => sum + setVolume(s), 0));
    case ChartMetric.TopSpeed: return round2(msToKmh(Math.max(...sets.map(setSpeed))));
    case ChartMetric.BestTime: {
      const times = sets.map((s) => s.time ?? 0).filter((t) => t > 0);
      return times.length ? round2(Math.min(...times)) : 0;
    }
    case ChartMetric.Distance: return round2(sets.reduce((sum, s) => sum + (s.distance ?? 0), 0));
    case ChartMetric.Longest: return round2(Math.max(...sets.map((s) => s.time ?? 0)));
    case ChartMetric.MaxReps: return Math.max(...sets.map((s) => s.reps ?? 0));
    case ChartMetric.TotalReps: return sets.reduce((sum, s) => sum + (s.reps ?? 0), 0);
    case ChartMetric.MinAssist: {
      // 0 kg Hilfe ist der beste Wert - "nichts gemessen" ist hier -1
      const withReps = sets.filter((s) => (s.reps ?? 0) > 0);
      return withReps.length ? round2(Math.min(...withReps.map((s) => s.weight ?? 0))) : -1;
    }
    case ChartMetric.CardioMinutes: return round1(sets.reduce((sum, s) => sum + (s.time ?? 0), 0) / 60);
    case ChartMetric.CardioKm: return round2(sets.reduce((sum, s) => sum + (s.distance ?? 0), 0) / 1000);
    case ChartMetric.AvgSpeed: {
      const d = sets.reduce((sum, s) => sum + (s.distance ?? 0), 0);
      const t = sets.reduce((sum, s) => sum + ((s.distance ?? 0) > 0 ? s.time ?? 0 : 0), 0);
      return d > 0 && t > 0 ? round1(msToKmh(d / t)) : 0;
    }
    case ChartMetric.AvgPower: {
      const p = sets.filter((s) => (s.power ?? 0) > 0);
      // Zeitgewichtet, wenn Dauer da ist (20 min mit 150 W zählen mehr als 2 min mit 300 W)
      const w = p.reduce((sum, s) => sum + (s.time ?? 1), 0);
      return p.length ? Math.round(p.reduce((sum, s) => sum + s.power! * (s.time ?? 1), 0) / w) : 0;
    }
    default: return 0;
  }
}

/** Ein Wert pro Einheit für die gewählte Übung und Kennzahl - chronologisch. */
export function exerciseSeries(workouts: readonly Workout[] | null | undefined, key: string, metric: ChartMetricValue | string): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (const w of chronological(workouts)) {
    const value = metricValue((w.sets ?? []).filter((s) => exerciseKey(s) === key && isWorkingSet(s)), metric);
    if (hasMetricValue(metric, value)) points.push({ date: w.date, value });
  }
  return points;
}

// ---------- Wochen, Serien, Heatmap ----------

export interface WeekBucket { weekStart: string; volume: number; distance: number; sessions: number; sets: number; load: number }

/** Volumen, Distanz und Anzahl Einheiten der letzten `weeks` Wochen (älteste zuerst). */
export function weeklyTotals(workouts: readonly Workout[] | null | undefined, weeks = 12, now = new Date()): WeekBucket[] {
  const thisWeek = startOfWeek(now);
  const buckets: WeekBucket[] = [];
  const byKey = new Map<string, WeekBucket>();
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const bucket = { weekStart: dateKey(start), volume: 0, distance: 0, sessions: 0, sets: 0, load: 0 };
    buckets.push(bucket);
    byKey.set(bucket.weekStart, bucket);
  }
  for (const w of workouts ?? []) {
    const bucket = byKey.get(dateKey(startOfWeek(w.date)));
    if (!bucket) continue;
    const summary = summarizeWorkout(w);
    bucket.volume = round1(bucket.volume + summary.volume);
    bucket.distance = round1(bucket.distance + summary.distance);
    bucket.sessions += 1;
    bucket.sets += summary.workingSets;
    bucket.load += summary.load;
  }
  return buckets;
}

/** Anzahl aufeinanderfolgender Wochen mit mindestens einer Einheit (diese oder letzte Woche als Start). */
export function weekStreak(workouts: readonly Workout[] | null | undefined, now = new Date()): number {
  const weeksWithTraining = new Set((workouts ?? []).map((w) => dateKey(startOfWeek(w.date))));
  let cursor = startOfWeek(now);
  // Läuft die aktuelle Woche noch ohne Training, zählt die Serie ab letzter Woche.
  if (!weeksWithTraining.has(dateKey(cursor))) cursor = addDays(cursor, -7);
  let streak = 0;
  while (weeksWithTraining.has(dateKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }
  return streak;
}

export interface MuscleShare { group: string; sets: number; share: number }

/** Sätze pro Muskelgruppe in den letzten `days` Tagen, absteigend sortiert. */
export function muscleDistribution(workouts: readonly Workout[] | null | undefined, days = 30, now = new Date()): MuscleShare[] {
  const since = now.getTime() - days * DAY_MS;
  const counts = new Map<string, number>();
  for (const w of workouts ?? []) {
    if (time(w.date) < since) continue;
    for (const s of w.sets ?? []) {
      if (!isWorkingSet(s)) continue;
      const group = s.muscleGroup || 'Other';
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return [...counts.entries()]
    .map(([group, sets]) => ({ group, sets, share: total ? sets / total : 0 }))
    .sort((a, b) => b.sets - a.sets || a.group.localeCompare(b.group));
}

export interface HeatDay { date: string; sets: number; sessions: number; level: number; future: boolean }
export interface Heatmap { columns: HeatDay[][]; months: { index: number; label: string }[] }

/** Heatmap im GitHub-Stil: `weeks` Spalten (Mo-So), Intensität 0-4 nach Anzahl Sätzen am Tag. */
export function activityHeatmap(workouts: readonly Workout[] | null | undefined, weeks = 26, now = new Date(), locale?: string): Heatmap {
  const perDay = new Map<string, { sets: number; sessions: number }>();
  for (const w of workouts ?? []) {
    const key = dateKey(w.date);
    const entry = perDay.get(key) ?? { sets: 0, sessions: 0 };
    entry.sets += (w.sets ?? []).length;
    entry.sessions += 1;
    perDay.set(key, entry);
  }
  const max = Math.max(1, ...[...perDay.values()].map((e) => e.sets));
  const todayKey = dateKey(now);
  const first = addDays(startOfWeek(now), -7 * (weeks - 1));

  const columns: HeatDay[][] = [];
  const months: Heatmap['months'] = [];
  let lastMonth = -1;
  for (let c = 0; c < weeks; c++) {
    const column: HeatDay[] = [];
    for (let r = 0; r < 7; r++) {
      const day = addDays(first, c * 7 + r);
      const key = dateKey(day);
      const entry = perDay.get(key) ?? { sets: 0, sessions: 0 };
      let level = 0;
      if (entry.sessions > 0) {
        const ratio = entry.sets / max;
        level = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
      }
      column.push({ date: key, ...entry, level, future: key > todayKey });
    }
    const month = addDays(first, c * 7).getMonth();
    if (month !== lastMonth) {
      months.push({ index: c, label: addDays(first, c * 7).toLocaleDateString(locale, { month: 'short' }) });
      lastMonth = month;
    }
    columns.push(column);
  }
  return { columns, months };
}

export type DatedSet = WorkoutSet & { date: string };

/** Letzter Satz einer Übung in der Historie (für "Previous log" und Vorbelegung). */
export function lastSetFor(workouts: readonly Workout[] | null | undefined, key: string): DatedSet | null {
  const sorted = chronological(workouts).reverse();
  for (const w of sorted) {
    const sets = (w.sets ?? []).filter((s) => exerciseKey(s) === key);
    const working = sets.filter(isWorkingSet);
    const pick = working.length ? working : sets;
    if (pick.length) return { ...pick[pick.length - 1], date: w.date };
  }
  return null;
}

/**
 * Letzter (Arbeits-)Satz pro Übung in EINEM Durchlauf - für Listen mit vielen Übungen (Katalog, Auswahl).
 * Gleiches Ergebnis wie lastSetFor() je Übung, aber O(Sätze) statt O(Übungen × Sätze).
 */
export function lastSetsByKey(workouts: readonly Workout[] | null | undefined): Map<string, DatedSet> {
  const result = new Map<string, DatedSet>();
  for (const w of chronological(workouts)) {
    const seenInWorkout = new Map<string, { last: WorkoutSet; working: WorkoutSet | null }>();
    for (const s of w.sets ?? []) {
      const key = exerciseKey(s);
      const entry = seenInWorkout.get(key) ?? { last: s, working: null };
      entry.last = s;
      if (isWorkingSet(s)) entry.working = s;
      seenInWorkout.set(key, entry);
    }
    // Spätere Einheiten überschreiben frühere; Arbeitssätze haben Vorrang vor Aufwärmsätzen derselben Einheit.
    for (const [key, entry] of seenInWorkout) {
      result.set(key, { ...(entry.working ?? entry.last), date: w.date });
    }
  }
  return result;
}

/** Wie oft wurde jede Übung insgesamt geloggt (Sätze)? */
export function usageCounts(workouts: readonly Workout[] | null | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const w of workouts ?? []) {
    for (const s of w.sets ?? []) counts.set(exerciseKey(s), (counts.get(exerciseKey(s)) ?? 0) + 1);
  }
  return counts;
}

/** Leitet den Einheiten-Typ aus den Kategorien der Sätze ab. */
export function inferWorkoutType(sets: readonly WorkoutSet[] | null | undefined): 'Gym' | 'Football' | 'Hybrid' {
  const categories = new Set((sets ?? []).map((s) => s.category).filter(Boolean));
  if (categories.has('Gym') && categories.has('Football')) return 'Hybrid';
  if (categories.has('Football')) return 'Football';
  if (categories.size === 0) {
    // Fallback für Altdaten ohne Kategorie
    const hasWeight = (sets ?? []).some((s) => trackingOf(s) === TrackingType.WeightReps);
    const hasField = (sets ?? []).some((s) => trackingOf(s) !== TrackingType.WeightReps);
    if (hasWeight && hasField) return 'Hybrid';
    return hasField ? 'Football' : 'Gym';
  }
  return 'Gym';
}

/** Vergleich zweier Werte in Prozent (null, wenn kein Vergleichswert). */
export function percentChange(current: number, previous: number | null | undefined): number | null {
  if (!(previous! > 0)) return null;
  return Math.round(((current - previous!) / previous!) * 100);
}
