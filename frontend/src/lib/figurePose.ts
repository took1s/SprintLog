// Grundlagen der Übungsfigur: Typen, Maße und Posen-Helfer. Bewegungen stehen in figure.ts und figureExtra.ts.

/** Punkt [x, y] im SVG-Koordinatensystem. */
export type Pt = [number, number];
/** Felder einer Pose: Gelenkwinkel (N = nah, F = fern, R/L = rechts/links in der Frontansicht) und Skalierungen. */
export const POSE_FIELDS = ['torso', 'head', 'aN', 'fN', 'aF', 'fF', 'tN', 'sN', 'tF', 'sF', 'ftN', 'ftF', 'shrug',
  'lean', 'aR', 'fR', 'aL', 'fL', 'tR', 'sR', 'tL', 'sL', 'thighScale',
  // Perspektivische Verkürzung (1 = volle Länge): Glied zeigt zum Betrachter hin oder von ihm weg.
  // ua = Oberarm, fa = Unterarm, th = Oberschenkel, sh = Unterschenkel; N = nah/rechts, F = fern/links.
  'uaN', 'faN', 'uaF', 'faF', 'thN', 'shN', 'thF', 'shF', 'torsoScale',
  // Krümmung des Rumpfs in Pixeln (+ = Rücken rund, - = Hohlkreuz)
  'bend'] as const;
export type PoseField = (typeof POSE_FIELDS)[number];
/** Gelenkwinkel einer Pose (siehe Kopfkommentar) + optional Zielposition des Ankers. Fehlende Winkel = NaN wie in JS. */
export type Pose = Partial<Record<PoseField, number>> & { at?: Pt };
/** Benannte Punkte des Skeletts (hip, shoulder, handN, ...). */
export type Skeleton = Record<string, Pt>;
export type Anchor = 'ground' | 'lowest' | string;
/** Punkt, an dem Hand oder Fuß festgehalten wird; null = in dieser Phase frei. */
export type Pin = Pt | ((s: Skeleton, phase: number) => Pt | null);
export type PinName = 'handN' | 'handF' | 'ankleN' | 'ankleF';

export interface Motion {
  label: string;
  view?: 'side' | 'front';
  duration: number;
  anchor?: Anchor;
  at: Pt;
  props?: string[];
  frames: Pose[];
  snap?: boolean;
  /** Hände/Füße, die an einem Punkt bleiben (Boden, Stange, Pedal): Ellbogen/Knie werden passend berechnet. */
  pins?: Partial<Record<PinName, Pin>>;
  /** Seite, auf die Ellbogen/Knie knicken (1/-1), wenn die Pose dafür nicht eindeutig ist. */
  pinSide?: Partial<Record<PinName, 1 | -1>>;
  /** Technik-Hinweise einer anderen Bewegung mitnutzen (gleiche Ausführung, anderes Gerät). */
  technique?: string;
}

export interface Technique { muscles: string[]; cues: string[] }

export const VIEW = Object.freeze({ W: 220, H: 200, GROUND: 188 });
export const { W, GROUND } = VIEW;
export const CX = W / 2;

export const L = { torso: 46, neck: 6, head: 8, ua: 26, fa: 23, th: 34, sh: 32, ft: 10 };

const rad = (d: number) => (d * Math.PI) / 180;
export const vec = (deg: number | undefined, len: number): Pt => [Math.sin(rad(deg ?? NaN)) * len, Math.cos(rad(deg ?? NaN)) * len];
export const add = (p: Pt, v: Pt): Pt => [p[0] + v[0], p[1] + v[1]];
export const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const lerp = (a: number | undefined, b: number | undefined, t: number) => (a ?? NaN) + ((b ?? NaN) - (a ?? NaN)) * t;
export const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);


const STAND: Pose = { torso: 180, aN: 4, fN: 4, aF: -4, fF: -4, tN: 3, sN: 0, tF: -3, sF: 0 };
export const pose = (overrides: Partial<Pose>): Pose => ({ ...STAND, ...overrides } as Pose);

/** Tauscht nahe/ferne Gliedmaßen (für Lauf-Zyklen). */
export function swapSides(p: Pose): Pose {
  return {
    ...p,
    aN: p.aF ?? p.aN, fN: p.fF ?? p.fN, aF: p.aN, fF: p.fN,
    tN: p.tF ?? p.tN, sN: p.sF ?? p.sN, tF: p.tN, sF: p.sN,
    ftN: p.ftF ?? p.ftN, ftF: p.ftN,
    uaN: p.uaF, faN: p.faF, uaF: p.uaN, faF: p.faN, thN: p.thF, shN: p.shF, thF: p.thN, shF: p.shN,
  };
}

export const GROUND_AT: Pt = [CX, GROUND];

/** Fuß darf zwischen zwei Posen nicht durch den Boden schwingen. */
export const aboveFloor = (side: 'N' | 'F'): Pin => (s) => {
  const [ankle, toe] = [s[`ankle${side}`], s[`toe${side}`]];
  return [ankle[0], Math.min(ankle[1], GROUND - 3 - Math.max(0, toe[1] - ankle[1]))];
};
