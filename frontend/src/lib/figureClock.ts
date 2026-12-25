// Zeitverlauf der Übungsfigur. Langsam-Modus: weniger Tempo und eine Pause an beiden Endpunkten der Bewegung.

import type { Motion } from './figurePose';

export interface FigureClock { phase: number; hold: number }

export const SLOW_FACTOR = 2.5;
export const HOLD_MS = 1000;
/** Längster Schritt: Nach einem Tab-Wechsel soll die Figur weiterlaufen, nicht springen. */
const MAX_STEP = 100;

/** Endpunkte gibt es nur bei Hin-und-her-Bewegungen (zwei Posen), nicht bei Lauf- oder Tretzyklen. */
const hasEnds = (m: Pick<Motion, 'frames' | 'snap'>) => m.frames.length === 2 && !m.snap;

/** Nächster Zustand nach `dt` Millisekunden. */
export function advanceFigure(c: FigureClock, dt: number, m: Pick<Motion, 'duration' | 'frames' | 'snap'>, slow: boolean): FigureClock {
  const step = Math.min(Math.max(dt, 0), MAX_STEP);
  if (!slow) return { phase: (c.phase + step / m.duration) % 1, hold: 0 };
  if (c.hold > 0) return { phase: c.phase, hold: Math.max(0, c.hold - step) };
  const next = c.phase + step / (m.duration * SLOW_FACTOR);
  if (hasEnds(m)) {
    const end = c.phase < 0.5 ? 0.5 : 1;
    if (next >= end) return { phase: end % 1, hold: HOLD_MS };
  }
  return { phase: next % 1, hold: 0 };
}
