// Start für Neulinge: welche Fragen kommen und welche Ziele passen - rein rechnerisch, ohne UI.
import type { PlanAnswers, PlanFocus, PlanLevel } from './planBuilder';

/** Womit jemand trainiert. Unbekannt (alle Konten vor dieser Frage) gilt als Fußball: dort bleibt alles, wie es war. */
export type Sport = 'football' | 'gym' | 'home';
export const SPORTS: readonly Sport[] = ['football', 'gym', 'home'];
export const isSport = (v: unknown): v is Sport => SPORTS.includes(v as Sport);

export type OnboardingStep = 'sport' | 'focus' | 'days' | 'match' | 'level' | 'plan';

/** Der Spieltag wird nur Fußballer gefragt. */
export function stepsFor(sport: Sport | null): OnboardingStep[] {
  return sport && sport !== 'football' ? ['sport', 'focus', 'days', 'level', 'plan'] : ['sport', 'focus', 'days', 'match', 'level', 'plan'];
}

export function focusesFor(sport: Sport | null): PlanFocus[] {
  if (sport === 'home') return ['fitness', 'strength'];
  if (sport === 'gym') return ['fitness', 'strength', 'muscle'];
  return ['football', 'speed', 'strength', 'muscle', 'rehab'];
}

/** Antworten an die Sportart anpassen: kein Spieltag und kein Fußball-Ziel ohne Fußball. */
export function answersFor(sport: Sport | null, a: PlanAnswers): PlanAnswers {
  const focuses = focusesFor(sport);
  return { ...a, sport, focus: focuses.includes(a.focus) ? a.focus : focuses[0]!, matchDay: sport && sport !== 'football' ? null : a.matchDay };
}

/** Neulinge starten mit dem leichtesten Stand - schwerer wird es von selbst. */
export const firstAnswers = (): PlanAnswers => ({ focus: 'football', daysPerWeek: 2, matchDay: null, level: 'Beginner' satisfies PlanLevel, sport: null });
