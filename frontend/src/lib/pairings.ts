// "Passt gut zu ...": feste Regeln, keine KI - funktioniert offline und gibt immer dieselbe Antwort.
// opposite = Gegenspieler: Sätze lassen sich abwechseln, der eine Muskel ruht, während der andere arbeitet.
// complete = trainiert, was bei der Übung zu kurz kommt.

import type { Exercise } from '../types';
import { EXERCISE_META, isHomeFriendly, metaFor, type Family } from './exerciseMeta';

export type PairReason = 'opposite' | 'complete';
type Rule = readonly [Family, PairReason];
const o = (...families: Family[]): Rule[] => families.map((f) => [f, 'opposite'] as const);
const c = (...families: Family[]): Rule[] => families.map((f) => [f, 'complete'] as const);

/** Reihenfolge = Rang. Mehrere Familien, damit auch zu Hause oder in kleiner Umgebung etwas passt. */
export const PAIRINGS: Partial<Record<Family, readonly Rule[]>> = {
  flatPress: [...o('row', 'pullup'), ...c('rearDelt', 'tricepsExtension')],
  inclinePress: [...o('row', 'pulldown', 'pullup'), ...c('rearDelt', 'lateralRaise')],
  declinePress: [...o('row', 'pullup'), ...c('rearDelt', 'overheadPress')],
  pushup: [...o('row', 'pullup', 'rearDelt'), ...c('backExtension', 'squat')],
  chestFly: [...o('rearDelt', 'row'), ...c('tricepsExtension')],
  dip: [...o('pullup', 'pulldown', 'row'), ...c('rearDelt', 'bicepsCurl')],
  overheadPress: [...o('pulldown', 'pullup'), ...c('rearDelt', 'lateralRaise')],
  handstand: [...o('pullup'), ...c('rearDelt', 'bodyHold', 'plank')],
  pullup: [...o('overheadPress', 'dip', 'handstand', 'pushup'), ...c('bicepsCurl', 'legRaise')],
  pulldown: [...o('overheadPress', 'inclinePress'), ...c('row', 'bicepsCurl')],
  row: [...o('flatPress', 'pushup'), ...c('rearDelt', 'bicepsCurl')],
  pullover: [...o('overheadPress'), ...c('row', 'rearDelt')],
  rearDelt: [...o('chestFly', 'pushup'), ...c('lateralRaise', 'rotatorCuff')],
  shrug: c('lateralRaise', 'rearDelt'),
  lateralRaise: c('rearDelt', 'overheadPress', 'handstand'),
  frontRaise: [...o('rearDelt'), ...c('lateralRaise')],
  rotatorCuff: c('rearDelt', 'overheadPress'),
  bicepsCurl: [...o('tricepsExtension', 'dip'), ...c('forearm')],
  tricepsExtension: [...o('bicepsCurl'), ...c('lateralRaise', 'pushup')],
  forearm: c('bicepsCurl', 'pullup'),
  squat: c('hamstringCurl', 'hipHinge', 'bridge', 'calfRaise', 'plank'),
  legPress: c('hamstringCurl', 'hipHinge', 'calfRaise'),
  lunge: c('bridge', 'hamstringCurl', 'hipAdduction', 'sidePlank'),
  singleLegSquat: c('bridge', 'hamstringCurl', 'hipAbduction'),
  kneeExtension: [...o('hamstringCurl'), ...c('bridge', 'calfRaise')],
  squatHold: [...o('hamstringCurl'), ...c('bridge', 'calfRaise')],
  deadlift: c('squat', 'lunge', 'plank', 'legRaise'),
  hipHinge: c('squat', 'lunge', 'legPress', 'plank'),
  bridge: c('squat', 'lunge', 'hipAbduction', 'plank'),
  hamstringCurl: [...o('kneeExtension'), ...c('squat', 'bridge', 'calfRaise')],
  gluteKickback: c('hipAbduction', 'squat', 'lunge'),
  hipAbduction: [...o('hipAdduction'), ...c('bridge', 'sidePlank')],
  hipAdduction: [...o('hipAbduction'), ...c('sidePlank', 'bridge')],
  calfRaise: c('hamstringCurl', 'squat'),
  crunch: [...o('backExtension'), ...c('sidePlank', 'coreControl')],
  legRaise: [...o('backExtension'), ...c('sidePlank', 'plank')],
  plank: [...o('backExtension'), ...c('sidePlank', 'bridge')],
  sidePlank: c('plank', 'backExtension', 'hipAdduction'),
  bodyHold: [...o('backExtension'), ...c('sidePlank')],
  coreControl: c('sidePlank', 'bridge'),
  rotation: c('plank', 'backExtension'),
  backExtension: [...o('crunch', 'plank'), ...c('bridge')],
  fullBody: c('pullup', 'row', 'plank'),
  powerLift: c('squat', 'pullup', 'plank'),
  jump: c('hamstringCurl', 'calfRaise', 'plank'),
  throw: c('jump', 'plank'),
  run: c('hamstringCurl', 'calfRaise', 'legMobility'),
  sprint: c('hamstringCurl', 'calfRaise', 'hipMobility'),
  agility: c('hipAdduction', 'hamstringCurl', 'hipMobility'),
  ballDrill: c('hipAdduction', 'hamstringCurl', 'hipMobility'),
};

/** Sehr schwer oder Reha (Askling): nur vorschlagen, wenn die Person sie schon macht. */
const SPECIAL: ReadonlySet<number> = new Set([50, 85, 168, 188, 198, 258, 259, 260, 274, 292, 297, 300]);
/** Leistenschutz: auf dem Platz gehört Copenhagen Adduction dazu. */
const COPENHAGEN = 85;

export interface Pairing { exercise: Exercise; reason: PairReason }

/**
 * Bis zu `limit` Übungen, je Familie eine. Aus der Familie gewinnt: schon mal gemacht > gleiches Gerät > die einfachste.
 * Geht die Übung ohne Geräte (zu Hause, auf dem Platz), passen auch nur Vorschläge ohne Geräte - sonst nützt der Tipp dort nichts.
 */
export function pairingsFor(
  exercise: Exercise,
  all: readonly Exercise[],
  opts: { exclude?: ReadonlySet<number>; used?: (id: number) => number; limit?: number } = {},
): Pairing[] {
  const { family, equipment } = metaFor(exercise);
  const rules = family ? PAIRINGS[family] ?? [] : [];
  const home = isHomeFriendly(exercise) || equipment === 'field'; // Auf dem Platz steht auch keine Maschine
  const allowed = (e: Exercise) => !SPECIAL.has(e.id) || (opts.used?.(e.id) ?? 0) > 0 || (e.id === COPENHAGEN && equipment === 'field');
  // Boden und Wand/Stuhl zählen als dasselbe Gerät
  const sameGear = (e: Exercise) => (home ? isHomeFriendly(e) : metaFor(e).equipment === equipment);
  // Rudern ist schon dabei -> kein zweites Rudern vorschlagen
  const covered = new Set(all.filter((e) => opts.exclude?.has(e.id)).map((e) => metaFor(e).family));
  const result: Pairing[] = [];
  for (const [target, reason] of rules) {
    if (covered.has(target)) continue;
    const best = all
      .filter((e) => e.id !== exercise.id && metaFor(e).family === target && allowed(e) && (!home || isHomeFriendly(e)))
      .map((e) => ({
        e, order: EXERCISE_META.get(e.id)?.order ?? 0,
        score: ((opts.used?.(e.id) ?? 0) > 0 ? 2 : 0) + (sameGear(e) ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.order - b.order)[0];
    if (best) result.push({ exercise: best.e, reason });
    if (result.length >= (opts.limit ?? 3)) break;
  }
  return result;
}
