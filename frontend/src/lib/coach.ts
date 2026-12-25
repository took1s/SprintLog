// Coach: schaut auf alles (Plan, Wochenplan, Erholung, Belastung, Befinden, Ziele) und sagt, was heute sinnvoll ist.
// Regelbasiert und nachvollziehbar - jede Empfehlung nennt ihre Gründe. Keine Diagnose, keine Medizin.

import type { LoadZone } from './program';
import type { RecoveryStatus, Region } from './recovery';
import type { DayKind } from './schedule';
import { readinessLevel, type ReadinessLevel } from './wellness';

export type TodayKind = 'train' | 'light' | 'rest' | 'match' | 'rehab' | 'team';

export type Reason =
  | { key: 'matchToday' }
  | { key: 'matchTomorrow' }
  | { key: 'restDay' }
  | { key: 'loadHigh' } | { key: 'loadDanger' } | { key: 'loadLow' }
  | { key: 'readinessLow'; value: number } | { key: 'readinessGood'; value: number }
  | { key: 'notRecovered'; region: Region; percent: number }
  | { key: 'recovered' }
  | { key: 'longBreak'; days: number }
  | { key: 'rehab' }
  | { key: 'rehabRest' }
  | { key: 'planNext'; day: string }
  | { key: 'trainedToday' }
  | { key: 'teamToday' } | { key: 'teamDouble' };

export interface CoachInput {
  now: Date;
  todayKind: DayKind | null;
  tomorrowKind: DayKind | null;
  loadZone: LoadZone;
  readiness: number | null;
  /** Einstufung gegen die eigene Norm (lib/readiness.ts); fehlt sie, gelten feste Grenzen. */
  readinessLevel?: ReadinessLevel | null;
  recovery: readonly RecoveryStatus[];
  daysSinceLast: number | null;
  trainedToday: boolean;
  rehab: boolean;
  /** Läuft ein Programm? Ohne Plan darf der Coach nicht "mach deinen Plan" sagen. */
  hasPlan: boolean;
  /** Name des nächsten Plan-Tags (falls ein Programm aktiv ist). */
  nextDay: string | null;
  /** Bereiche, die der nächste Plan-Tag hauptsächlich belastet. */
  nextDayRegions: readonly Region[];
  /** Heute Mannschaftstraining laut Wochenplan (noch nicht erfasst). */
  teamToday?: boolean;
}

export interface CoachToday {
  kind: TodayKind;
  reasons: Reason[];
  /** Darf der Plan-Tag gestartet werden (oder lieber nicht)? */
  startPlan: boolean;
  /** Trainieren ja, aber es gibt (noch) keinen Plan. */
  noPlan?: boolean;
}

const READY = 75;

export function coachToday(c: CoachInput): CoachToday {
  const reasons: Reason[] = [];
  const ready = c.readinessLevel ?? readinessLevel(c.readiness);
  const notReady = c.recovery.filter((r) => r.percent < READY).sort((a, b) => a.percent - b.percent);
  const blocking = notReady.filter((r) => c.nextDayRegions.includes(r.region) || r.region === 'system');

  if (c.trainedToday) return { kind: 'rest', reasons: [{ key: 'trainedToday' }], startPlan: false };
  if (c.todayKind === 'match') return { kind: 'match', reasons: [{ key: 'matchToday' }], startPlan: false };
  if (c.rehab) {
    // Der Wochenplan gilt auch in der Reha: Ruhetag = Ruhe (das Gewebe heilt in den Pausen)
    if (c.todayKind === 'rest') return { kind: 'rest', reasons: [{ key: 'restDay' }, { key: 'rehabRest' }], startPlan: false };
    if (c.loadZone === 'danger') return { kind: 'rest', reasons: [{ key: 'loadDanger' }, { key: 'rehabRest' }], startPlan: false };
    reasons.push({ key: 'rehab' });
    if (c.nextDay) reasons.push({ key: 'planNext', day: c.nextDay });
    return { kind: 'rehab', reasons, startPlan: true };
  }

  let kind: TodayKind = 'train';
  if (c.todayKind === 'rest') { kind = 'rest'; reasons.push({ key: 'restDay' }); }
  if (c.tomorrowKind === 'match') { kind = kind === 'rest' ? 'rest' : 'light'; reasons.push({ key: 'matchTomorrow' }); }
  if (c.loadZone === 'danger') { kind = 'rest'; reasons.push({ key: 'loadDanger' }); }
  else if (c.loadZone === 'high' && kind === 'train') { kind = 'light'; reasons.push({ key: 'loadHigh' }); }
  if (c.readiness != null && ready === 'low') { kind = kind === 'train' ? 'light' : kind; reasons.push({ key: 'readinessLow', value: c.readiness }); }
  if (blocking.length && kind === 'train') { kind = 'light'; reasons.push({ key: 'notRecovered', region: blocking[0].region, percent: blocking[0].percent }); }

  // Lange Pause: lieber locker wieder einsteigen als gar nicht (auch an einem Ruhetag)
  if (c.daysSinceLast != null && c.daysSinceLast >= 4 && kind === 'rest' && !reasons.some((r) => r.key === 'loadDanger')) {
    kind = 'light';
    reasons.push({ key: 'longBreak', days: c.daysSinceLast });
  }

  // Mannschaftstraining: an einem freien Tag ist das die Einheit des Tages; an einem eigenen Trainingstag ein Doppeltag
  if (c.teamToday) {
    if (c.todayKind === 'rest') {
      const i = reasons.findIndex((r) => r.key === 'restDay' || r.key === 'longBreak');
      if (i >= 0) reasons.splice(i, 1);
      reasons.unshift({ key: 'teamToday' });
      return { kind: 'team', reasons, startPlan: false };
    }
    reasons.unshift({ key: 'teamDouble' });
  }

  if (kind === 'train') {
    if (c.readiness != null && ready === 'good') reasons.push({ key: 'readinessGood', value: c.readiness });
    if (c.recovery.length && !notReady.length) reasons.push({ key: 'recovered' });
    if (c.loadZone === 'low') reasons.push({ key: 'loadLow' });
    if (c.nextDay) reasons.push({ key: 'planNext', day: c.nextDay });
  }
  return kind === 'train' && !c.hasPlan ? { kind, reasons, startPlan: false, noPlan: true } : { kind, reasons, startPlan: kind === 'train' };
}

/** Hauptsächlich belastete Bereiche einer Übungsliste (für "passt der nächste Plan-Tag zur Erholung?"). */
export function regionsOf(items: readonly { region: Region | null; sets: number }[]): Region[] {
  const sum = new Map<Region, number>();
  for (const i of items) if (i.region) sum.set(i.region, (sum.get(i.region) ?? 0) + i.sets);
  const total = [...sum.values()].reduce((a, b) => a + b, 0);
  return [...sum.entries()].filter(([, v]) => total > 0 && v / total >= 0.25).map(([r]) => r);
}
