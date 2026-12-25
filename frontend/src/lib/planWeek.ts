// Woche im Bereich «План»: was an jedem Tag war oder ansteht und wie hoch sein Balken ist. Reine Funktionen (getestet).
// Höhe = Arbeitssätze: die einzige Größe, die geplante UND eingetragene Einheiten gemeinsam haben. Belastung (RPE × Minuten)
// gibt es erst nach dem Training. Wo Sätze nichts sagen (Spiel, Mannschaft, langer Lauf), ist der Balken fest gleich hoch -
// geschätzt wird nichts.
import { isWorkingSet, trackingOf } from './analytics';
import { indexByDay } from './calendar';
import { adjustForMd, mdInfo, type MdLabel } from './matchDay';
import { displayStatus, type PlannedExercise, type PlannedWorkout } from './planned';
import { currentWeek, dayForWeekday, effectivePrescription, type EffectivePrescription, type ProgramStatus } from './program';
import { addDays, parseDay } from './routines';
import { isTeamDay, kindOf, WEEKDAYS, weekdayOf } from './schedule';
import { localDay } from './wellness';
import type { ProgramDay, TrackingType, TrainingProgram, Workout } from '../types';

export type WeekEvent =
  /** item: geplante Einheit, aus der dieses Training entstanden ist */
  | { kind: 'logged'; workout: Workout; item: PlannedWorkout | null; sets: number | null; open: false }
  | { kind: 'match'; sets: null; open: boolean }
  | { kind: 'team'; sets: null; open: boolean }
  /** day = null: Trainingstag, aber welcher Plan-Tag dran ist, steht nicht fest */
  | { kind: 'plan'; day: ProgramDay | null; exercises: EffectivePrescription[]; sets: number | null; lighter: { label: MdLabel; pct: number } | null; open: boolean }
  | { kind: 'extra'; item: PlannedWorkout; sets: number | null; open: boolean };

export type BarTone = 'rest' | 'done' | 'planned' | 'missed';

export interface PlanWeekDay {
  day: string;
  date: Date;
  isToday: boolean;
  past: boolean;
  tone: BarTone;
  /** Zeichen über dem Balken: Spiel vor Mannschaft vor "mehr als ein Termin". */
  mark: 'match' | 'team' | 'more' | null;
  /** Wichtigstes zuerst; leer = Ruhetag. */
  events: WeekEvent[];
  /** Arbeitssätze des Tages; null = kein Training oder in Sätzen nicht messbar. */
  sets: number | null;
  /** Balkenhöhe 0-1. */
  height: number;
}

export const REST_HEIGHT = 0.05;
/** Training ohne vergleichbare Zahl: immer gleich hoch. */
export const PLAIN_HEIGHT = 0.6;
/** Auch eine sehr kurze Einheit bleibt deutlich über dem Ruhetag. */
export const MIN_HEIGHT = 0.2;

/** Ein 40-Minuten-Lauf ist "1 Satz": ab dieser Dauer (s) sagt die Satzzahl nichts mehr. */
const LONG_SET = 300;
type Measured = { trackingType?: TrackingType | null; time?: number | null };
const setsMeaningful = (x: Measured) => x.trackingType !== 'Cardio' && !(x.trackingType === 'Duration' && (x.time ?? 0) > LONG_SET);

function plannedSets(list: readonly (Measured & { sets: number })[]): number | null {
  return list.length && list.every(setsMeaningful) ? list.reduce((n, x) => n + x.sets, 0) : null;
}
function loggedSets(w: Workout): number | null {
  const sets = (w.sets ?? []).filter(isWorkingSet);
  return sets.length && sets.every((s) => setsMeaningful({ trackingType: trackingOf(s), time: s.time })) ? sets.length : null;
}

export interface PlanWeekInput {
  now: Date;
  program: TrainingProgram | null;
  status: Pick<ProgramStatus, 'next' | 'nextBy' | 'doneToday'> | null;
  workouts: readonly Workout[];
  planned: readonly PlannedWorkout[];
  trackingType: (exerciseId: number) => TrackingType | null | undefined;
}

/** Vorgaben eines Plan-Tags an einem Datum: Planwoche und Nähe zum Spiel wie beim Start der Einheit. */
export function prescriptionsOn(program: TrainingProgram, day: ProgramDay, key: string, now: Date) {
  const d = parseDay(key);
  const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), now.getHours(), now.getMinutes());
  const week = currentWeek(program, key === localDay(now) ? now : at);
  const md = mdInfo(key, program);
  const info = md && md.label !== 'MD' ? md : null;
  return {
    exercises: day.exercises.map((x) => adjustForMd(effectivePrescription(x, program, week), info)),
    lighter: info && info.volume < 1 ? { label: info.label, pct: Math.round((1 - info.volume) * 100) } : null,
  };
}

/**
 * Plan-Tage ohne feste Wochentage (z. B. A/B an drei Tagen): ab heute der Reihe nach, wie die App sie auch vorschlägt.
 * Ohne Trainingstage im Wochenplan steht nur der nächste Tag fest - er ist jederzeit dran, also heute.
 */
function rotation(i: PlanWeekInput, days: readonly string[], today: string, replaced: ReadonlySet<string>): Map<string, ProgramDay> {
  const out = new Map<string, ProgramDay>();
  const { program, status } = i;
  if (!program || !status?.next || status.nextBy !== 'rotation') return out;
  const order = [...program.days].sort((a, b) => a.position - b.position);
  let index = order.findIndex((d) => d.id === status.next!.id);
  if (index < 0) return out;
  if (!program.trainingDays) {
    if (!status.doneToday && !replaced.has(today) && kindOf(program, weekdayOf(parseDay(today))) !== 'match') out.set(today, order[index]!);
    return out;
  }
  if (WEEKDAYS.some((wd) => dayForWeekday(program, wd))) return out;
  for (const day of days) {
    if (day < today || replaced.has(day) || (day === today && status.doneToday) || kindOf(program, weekdayOf(parseDay(day))) !== 'training') continue;
    out.set(day, order[index]!);
    index = (index + 1) % order.length;
  }
  return out;
}

export function planWeek(i: PlanWeekInput): PlanWeekDay[] {
  const { program, now } = i;
  const today = localDay(now);
  const monday = addDays(today, -weekdayOf(parseDay(today)));
  const days = WEEKDAYS.map((n) => addDays(monday, n));
  const logged = indexByDay(i.workouts);
  const items = i.planned.filter((p) => p.pending !== 'delete' && p.status !== 'skipped');
  const replaced = new Set(items.filter((p) => p.replacesPlan).map((p) => p.date));
  const rotating = rotation(i, days, today, replaced);
  const programDays = new Set((program?.days ?? []).map((d) => d.id));
  /** Vor dem Start des Plans gab es ihn nicht - dort ist nichts "verpasst". */
  const since = program?.startedAt ? localDay(new Date(program.startedAt)) : '';

  const week = days.map((day): PlanWeekDay => {
    const date = parseDay(day);
    const wd = weekdayOf(date);
    const open = day >= today;
    const own = logged.get(day)?.workouts ?? [];
    const schedule = day >= since ? program : null;
    const kind = kindOf(schedule, wd);
    const has = (type: string) => own.some((w) => w.workoutType === type);
    const events: WeekEvent[] = [];

    const itemOf = (w: Workout) => items.find((p) => p.workoutClientId && p.workoutClientId === w.clientId) ?? null;
    const done = own.map((workout): WeekEvent => ({ kind: 'logged', workout, item: itemOf(workout), sets: loggedSets(workout), open: false }));

    if (kind === 'match' && !has('Match')) events.push({ kind: 'match', sets: null, open });

    const extras = items.filter((p) => p.date === day && !(p.workoutClientId && own.some((w) => w.clientId === p.workoutClientId)))
      .map((item): WeekEvent => ({
        kind: 'extra', item, open: open && item.status === 'planned',
        sets: plannedSets(item.exercises.map((x: PlannedExercise) => ({ sets: x.sets, time: x.time, trackingType: i.trackingType(x.exerciseId) }))),
      }));
    const replacing = extras.filter((e) => e.kind === 'extra' && e.item.replacesPlan);

    // Plan-Tag: offen, solange an dem Tag nichts aus dem Plan eingetragen ist. Vergangenes gilt auch mit freiem Training als erledigt.
    const trained = own.some((w) => (w.programDayId != null && programDays.has(w.programDayId)) || (!open && w.workoutType !== 'Match' && w.workoutType !== 'Team'));
    const planDay = rotating.get(day) ?? (program && schedule ? dayForWeekday(program, wd) : null);
    const plan: WeekEvent[] = [];
    if (program && (kind === 'training' || rotating.has(day)) && !trained && !replaced.has(day)) {
      const p = planDay ? prescriptionsOn(program, planDay, day, now) : null;
      plan.push({
        kind: 'plan', day: planDay, exercises: p?.exercises ?? [], lighter: p?.lighter ?? null, open,
        sets: p ? plannedSets(p.exercises.map((x) => ({ ...x, trackingType: x.trackingType ?? i.trackingType(x.exerciseId) }))) : null,
      });
    }
    const ahead = [...replacing, ...plan, ...extras.filter((e) => !replacing.includes(e))];
    // Heute und später: erst, was noch kommt. Vergangenes: erst, was war.
    events.push(...(open ? [...ahead, ...done] : [...done, ...ahead]));
    if (isTeamDay(schedule, wd) && !has('Team')) events.push({ kind: 'team', sets: null, open });

    const known = events.map((e) => e.sets).filter((n): n is number => n != null);
    const tone: BarTone = !events.length ? 'rest'
      : done.length || events.some((e) => e.kind === 'extra' && e.item.status === 'done') ? 'done'
      : open ? 'planned' : 'missed';
    const mark = kind === 'match' || has('Match') ? 'match' : has('Team') || events.some((e) => e.kind === 'team') ? 'team' : events.length > 1 ? 'more' : null;
    return { day, date, mark, isToday: day === today, past: day < today, tone, events, sets: known.length ? known.reduce((a, b) => a + b, 0) : null, height: 0 };
  });

  const max = Math.max(1, ...week.map((d) => d.sets ?? 0));
  for (const d of week) d.height = !d.events.length ? REST_HEIGHT : d.sets == null ? PLAIN_HEIGHT : Math.max(MIN_HEIGHT, d.sets / max);
  return week;
}

/** Status eines vergangenen, nicht eingetragenen Termins (nur für Anzeige). */
export const isMissed = (e: WeekEvent, day: Pick<PlanWeekDay, 'day' | 'past'>, today: string): boolean =>
  day.past && e.kind !== 'logged' && !(e.kind === 'extra' && displayStatus(e.item, today) === 'done');
