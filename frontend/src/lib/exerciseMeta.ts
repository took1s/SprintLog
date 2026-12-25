// Einordnung aller Standard-Übungen: Bewegungsfamilie, nötiges Gerät, Haupt- und Nebenmuskeln.
// Steht im Frontend wie bodyweight.ts und aliases.ts: Der Filter funktioniert dadurch offline und ohne Datenbank-Umbau.
// Eigene Übungen haben keinen Eintrag - dafür rät `metaFor` vorsichtig aus Muskelgruppe und Name.

import type { Exercise } from '../types';

export const MUSCLES = ['chest', 'lats', 'upperBack', 'lowerBack', 'shoulders', 'rearDelts', 'biceps', 'triceps', 'forearms',
  'abs', 'obliques', 'glutes', 'abductors', 'quads', 'hamstrings', 'adductors', 'calves', 'hipFlexors'] as const;
export type Muscle = (typeof MUSCLES)[number];

/** Was man MINDESTENS braucht. support = Wand, Stuhl, Sofa, Stufe oder Handtuch - gibt es in jeder Wohnung. */
export const EQUIPMENT = ['none', 'support', 'bench', 'bar', 'band', 'dumbbell', 'kettlebell', 'barbell', 'cable', 'machine', 'cardio', 'field', 'other'] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export interface ExerciseMeta {
  /** null = eigene Übung ohne Einordnung */
  family: Family | null;
  /** null = unbekannt (eigene Übung) */
  equipment: Equipment | null;
  primary: readonly Muscle[];
  secondary: readonly Muscle[];
}

/** Kurzschreibweise der Mitglieder: "id gerät" oder "id gerät hauptmuskeln/nebenmuskeln", wenn die Muskeln von der Familie abweichen. */
interface FamilyDef { p: Muscle[]; s: Muscle[]; items: string }
const family = (p: Muscle[], s: Muscle[], items: string): FamilyDef => ({ p, s, items });

export const FAMILIES = {
  // ---- Drücken ----
  flatPress: family(['chest'], ['triceps', 'shoulders'], '1 barbell, 30 dumbbell, 18 machine, 108 machine, 141 machine, 138 barbell, 78 barbell triceps/chest+shoulders'),
  inclinePress: family(['chest'], ['shoulders', 'triceps'], '59 barbell, 60 dumbbell, 120 machine, 142 machine'),
  declinePress: family(['chest'], ['triceps', 'shoulders'], '131 barbell, 132 dumbbell'),
  pushup: family(['chest'], ['triceps', 'shoulders', 'abs'], '46 none, 266 none, 285 support, 284 support, 139 support, 140 none triceps/chest+shoulders, 288 none, 289 none chest/obliques+triceps, 287 none, 290 none shoulders/upperBack+chest'),
  chestFly: family(['chest'], ['shoulders'], '61 cable, 62 machine, 133 dumbbell, 134 dumbbell, 123 cable, 135 cable'),
  dip: family(['chest', 'triceps'], ['shoulders'], '20 bar, 144 bar, 112 machine, 181 support triceps/shoulders+chest, 182 machine triceps/chest'),
  overheadPress: family(['shoulders'], ['triceps'], '68 barbell, 40 dumbbell, 101 barbell, 109 machine, 160 dumbbell, 167 machine, 143 barbell shoulders/chest+triceps, 222 kettlebell shoulders/glutes+abs'),
  handstand: family(['shoulders'], ['triceps', 'abs'], '286 none, 168 support, 292 support'),
  // ---- Ziehen ----
  pullup: family(['lats'], ['biceps', 'upperBack', 'forearms'], '17 bar, 65 bar, 149 bar, 150 bar, 111 machine, 296 bar, 295 bar upperBack/lats+forearms, 297 bar lats/triceps+chest, 294 bar forearms/lats'),
  pulldown: family(['lats'], ['biceps', 'upperBack'], '44 cable, 23 cable, 28 cable, 147 machine, 148 cable'),
  row: family(['upperBack', 'lats'], ['biceps', 'rearDelts'], '26 barbell, 31 barbell, 38 dumbbell, 36 dumbbell, 14 cable, 45 dumbbell, 64 machine, 110 machine, 145 machine, 146 machine, 151 barbell, 152 barbell, 153 barbell, 94 bar'),
  pullover: family(['lats'], ['chest', 'triceps'], '66 cable, 136 dumbbell, 137 machine'),
  rearDelt: family(['rearDelts'], ['upperBack'], '27 dumbbell, 71 cable, 162 machine, 163 cable, 225 band, 166 dumbbell upperBack/rearDelts+shoulders, 298 none upperBack/rearDelts'),
  shrug: family(['upperBack'], ['forearms'], '72 dumbbell, 158 barbell'),
  // ---- Schultern und Arme ----
  lateralRaise: family(['shoulders'], ['upperBack'], '69 dumbbell, 121 cable, 19 machine, 161 barbell'),
  frontRaise: family(['shoulders'], ['chest'], '70 dumbbell, 164 cable, 165 barbell'),
  rotatorCuff: family(['shoulders'], ['rearDelts'], '226 band'),
  bicepsCurl: family(['biceps'], ['forearms'], '9 barbell, 13 dumbbell, 15 dumbbell, 22 barbell, 43 dumbbell, 77 barbell, 117 machine, 122 cable, 169 dumbbell, 170 dumbbell, 171 dumbbell, 172 cable, 174 cable, 175 machine, 173 barbell forearms/biceps'),
  tricepsExtension: family(['triceps'], ['shoulders'], '8 cable, 176 cable, 178 cable, 25 dumbbell, 177 cable, 16 dumbbell, 179 barbell, 180 dumbbell, 24 machine, 291 bar'),
  forearm: family(['forearms'], [], '10 dumbbell, 11 dumbbell, 183 other'),
  // ---- Beine ----
  squat: family(['quads', 'glutes'], ['adductors', 'lowerBack'], '105 none quads+glutes/adductors, 304 none adductors+glutes/quads, 184 kettlebell, 37 dumbbell, 35 barbell, 73 barbell quads/glutes+abs, 185 barbell, 186 barbell, 187 barbell, 107 machine, 74 machine, 116 machine, 125 machine'),
  legPress: family(['quads', 'glutes'], ['hamstrings'], '7 machine, 189 machine'),
  lunge: family(['quads', 'glutes'], ['hamstrings', 'adductors'], '41 none, 102 none, 76 none, 33 support, 103 none adductors+glutes/quads, 303 none adductors+quads/glutes, 301 none glutes+abductors/quads, 302 none, 203 machine'),
  singleLegSquat: family(['quads', 'glutes'], ['abductors', 'calves'], '300 none, 98 support, 306 support'),
  kneeExtension: family(['quads'], ['hipFlexors'], '2 machine, 191 machine, 188 support, 198 none'),
  squatHold: family(['quads'], ['glutes'], '200 support, 199 band'),
  deadlift: family(['glutes', 'hamstrings', 'lowerBack'], ['quads', 'upperBack', 'forearms'], '63 barbell, 155 barbell glutes+adductors+quads/hamstrings+lowerBack, 29 barbell, 42 dumbbell, 154 barbell upperBack+lowerBack/glutes+forearms'),
  hipHinge: family(['hamstrings', 'glutes'], ['lowerBack'], '49 barbell, 195 dumbbell, 97 dumbbell, 194 barbell, 156 barbell, 193 cable glutes/hamstrings, 99 kettlebell glutes+hamstrings/lowerBack+abs, 259 none hamstrings/glutes'),
  bridge: family(['glutes'], ['hamstrings'], '39 none, 263 none, 311 none, 312 support hamstrings+glutes/abs, 75 barbell, 115 machine, 192 support, 261 support hamstrings/glutes'),
  hamstringCurl: family(['hamstrings'], ['calves', 'glutes'], '3 machine, 113 machine, 190 machine, 313 support, 262 other, 50 support, 264 band, 204 machine, 258 none, 260 support'),
  gluteKickback: family(['glutes'], ['hamstrings'], '307 none, 126 cable, 114 machine'),
  hipAbduction: family(['abductors'], ['glutes'], '310 none, 309 none, 308 none, 227 band, 202 cable, 5 machine'),
  hipAdduction: family(['adductors'], ['abs', 'obliques'], '85 support, 6 machine adductors/'),
  calfRaise: family(['calves'], [], '4 none, 201 none, 21 machine, 124 machine, 196 machine, 197 support'),
  // ---- Rumpf ----
  crunch: family(['abs'], ['hipFlexors'], '81 none abs/, 265 none, 270 none abs/, 206 none abs+obliques/hipFlexors, 269 none obliques/abs, 207 none, 205 bench, 79 cable abs/obliques, 118 machine abs/'),
  legRaise: family(['abs', 'hipFlexors'], [], '210 none, 267 none abs/hipFlexors, 268 none, 271 none, 293 bar abs+hipFlexors/forearms, 55 bar abs+hipFlexors/forearms, 208 bar abs+hipFlexors/lats, 209 machine'),
  plank: family(['abs'], ['shoulders', 'glutes'], '47 none, 275 none, 280 none abs/quads+shoulders, 276 none glutes/abs+shoulders, 277 none abs/obliques+shoulders, 278 none abs/triceps+shoulders, 211 none abs+hipFlexors/shoulders'),
  sidePlank: family(['obliques'], ['abductors', 'abs'], '48 none, 279 none'),
  bodyHold: family(['abs'], ['hipFlexors'], '95 none, 273 none, 272 none abs+hipFlexors/triceps, 274 bench abs/lats'),
  coreControl: family(['abs'], ['obliques', 'lowerBack'], '104 none, 212 none abs+lowerBack/glutes, 96 cable abs+obliques/, 80 other abs/lats'),
  rotation: family(['obliques'], ['abs'], '53 none, 54 cable, 119 machine, 213 barbell'),
  backExtension: family(['lowerBack'], ['glutes', 'hamstrings'], '159 none, 299 none, 67 machine, 157 machine glutes+lowerBack/hamstrings'),
  // ---- Ganzkörper, Kraft und Sprung ----
  fullBody: family(['abs', 'shoulders'], ['quads', 'glutes'], '224 none, 281 none, 282 none triceps+glutes/shoulders+abs, 283 none abs+hamstrings/shoulders, 214 kettlebell'),
  powerLift: family(['glutes', 'quads'], ['hamstrings', 'upperBack'], '100 barbell, 215 barbell, 223 kettlebell glutes+shoulders/hamstrings, 217 barbell'),
  jump: family(['quads', 'glutes'], ['calves'], '90 none, 216 none, 314 none, 315 none, 34 none, 91 none glutes+abductors/quads, 221 none calves/quads, 51 bench, 52 bench, 220 other'),
  throw: family(['abs'], ['shoulders', 'lats'], '32 other chest/shoulders+triceps, 218 other, 219 other obliques/abs+shoulders'),
  // ---- Ausdauer und Feld ----
  cardioMachine: family(['quads'], ['glutes', 'calves'], '127 cardio, 253 cardio glutes/calves, 84 cardio, 130 cardio, 129 cardio, 128 cardio glutes+quads/calves, 83 cardio upperBack+quads/lats, 254 cardio lats/triceps+abs'),
  cardioFree: family(['calves'], ['quads', 'shoulders'], '257 none, 317 none hipFlexors/calves, 318 none hamstrings/calves, 319 none shoulders/abs, 82 other, 255 other shoulders/abs+forearms, 256 other lats+shoulders/upperBack'),
  run: family(['quads', 'hamstrings', 'calves'], ['glutes'], '106 field, 235 field, 93 field, 87 field, 234 field, 233 field, 232 field'),
  sprint: family(['hamstrings', 'glutes'], ['quads', 'calves'], '12 field, 231 field, 89 field, 228 field, 230 other, 229 other quads+glutes/calves, 92 field hipFlexors+calves/hamstrings'),
  agility: family(['quads', 'calves'], ['glutes', 'adductors'], '316 none calves/quads, 56 other, 57 field, 58 field, 88 field'),
  ballDrill: family(['quads'], ['adductors', 'calves'], '239 field, 238 field, 240 field, 241 field, 237 field, 236 field'),
  balance: family(['calves'], ['abductors'], '86 none'),
  // ---- Beweglichkeit ----
  hipMobility: family(['hipFlexors'], ['glutes', 'adductors'], '246 none hipFlexors/quads, 243 support quads+hipFlexors/, 242 none glutes/adductors, 323 none glutes/hipFlexors, 326 none adductors/, 247 none adductors/, 305 none adductors+glutes/calves, 244 none, 251 none hamstrings+hipFlexors/'),
  legMobility: family(['hamstrings'], ['calves'], '245 none hamstrings/, 324 none quads/hipFlexors, 325 support calves/, 248 none calves/, 320 none, 252 other quads+hamstrings/calves'),
  upperMobility: family(['upperBack'], ['shoulders', 'lowerBack'], '249 none, 250 none lowerBack+upperBack/abs, 322 none lowerBack+lats/shoulders, 321 none abs/lowerBack, 327 none shoulders/upperBack'),
} satisfies Record<string, FamilyDef>;

export type Family = keyof typeof FAMILIES;
export const FAMILY_KEYS = Object.keys(FAMILIES) as Family[];

const list = (text: string): Muscle[] => text.split('+').filter(Boolean) as Muscle[];

/** Übungs-ID -> Einordnung. Die Reihenfolge in der Familie (einfach -> speziell) ist auch die Anzeige-Reihenfolge. */
export const EXERCISE_META: ReadonlyMap<number, ExerciseMeta & { family: Family; equipment: Equipment; order: number }> = new Map(
  FAMILY_KEYS.flatMap((key) => {
    const def: FamilyDef = FAMILIES[key];
    return def.items.split(', ').map((item, order) => {
      const [id, equipment, muscles] = item.split(' ');
      const [p, s] = muscles?.split('/') ?? [];
      return [Number(id), {
        family: key, equipment: equipment as Equipment, order,
        primary: muscles ? list(p) : def.p, secondary: muscles ? list(s ?? '') : def.s,
      }] as const;
    });
  }),
);

/** Eigene Übungen: Muskeln grob aus der gewählten Muskelgruppe. */
const GROUP_MUSCLES: Record<string, Muscle[]> = {
  Chest: ['chest'], Back: ['lats', 'upperBack'], Shoulders: ['shoulders'], Arms: ['biceps', 'triceps'], Core: ['abs'],
  Legs: ['quads', 'glutes', 'hamstrings'], 'Legs/Back': ['glutes', 'hamstrings', 'lowerBack'], 'Back/Legs': ['glutes', 'hamstrings', 'lowerBack'],
};
/** Eigene Übungen: Gerät aus dem Namen, nur wenn es eindeutig dasteht. */
const NAME_EQUIPMENT: [RegExp, Equipment][] = [
  [/dumbbell|kurzhantel|гантел/i, 'dumbbell'], [/kettlebell|гир[яиюе]/i, 'kettlebell'], [/barbell|langhantel|штанг/i, 'barbell'],
  [/cable|kabel|блок|кроссовер|latzug/i, 'cable'], [/machine|maschine|gerät|smith|тренаж[её]р|смит|hammer strength|beinpresse|leg press/i, 'machine'],
  [/pull[- ]?up|chin[- ]?up|klimmzug|подтягив|турник|брусь/i, 'bar'], [/\bband\b|resistance band|widerstandsband|резинк|эспандер/i, 'band'],
];

export function metaFor(exercise: Pick<Exercise, 'id' | 'name' | 'muscleGroup'> & { isCustom?: boolean }): ExerciseMeta {
  const known = exercise.isCustom ? undefined : EXERCISE_META.get(exercise.id);
  if (known) return known;
  return {
    family: null, primary: GROUP_MUSCLES[exercise.muscleGroup ?? ''] ?? [], secondary: [],
    equipment: NAME_EQUIPMENT.find(([re]) => re.test(exercise.name))?.[1] ?? null,
  };
}

/** Geht zu Hause ohne Sportgerät? Eigene Übungen ohne erkennbares Gerät bleiben sichtbar - lieber eine zu viel als eine verschwundene. */
export function isHomeFriendly(exercise: Parameters<typeof metaFor>[0]): boolean {
  const { equipment } = metaFor(exercise);
  return equipment === null || equipment === 'none' || equipment === 'support';
}
