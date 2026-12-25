// Animierte Übungsfigur (SVG) - eigene Skelett-Animation, keine fremden Bilder/Lizenzen, offline.
//
// Modell: Gelenke mit absoluten Winkeln in Grad.  0 = zeigt nach unten, 90 = nach vorne (rechts),
// 180 = nach oben, -90 = nach hinten. Seitenansicht ("side") oder Frontansicht ("front").
// Eine Bewegung besteht aus Keyframes; dazwischen wird weich interpoliert (Sinus-Easing) und geloopt.
// Ein "Anker" hält einen Körperpunkt fest (z. B. Füße am Boden, Hände an der Stange).

import type { Exercise, TrackingType } from '../types';

import { aboveFloor, add, CX, ease, GROUND, GROUND_AT, L, lerp, mid, pose, POSE_FIELDS, swapSides, vec, VIEW, W } from './figurePose';
import type { Anchor, Motion, Pin, PinName, Pose, Pt, Skeleton, Technique } from './figurePose';
import { bodyweightMotions } from './figureBodyweight';
import { extraMotions } from './figureExtra';
import { EXTRA_TECHNIQUE } from './figureTechnique';
import { circle, EXTRA_BACK_PROPS, f1, line, rect, renderExtraProp } from './figureProps';

export { POSE_FIELDS, VIEW } from './figurePose';
export type { Anchor, Motion, Pose, PoseField, Pt, Skeleton, Technique } from './figurePose';

const G = GROUND;

// ---------------------------------------------------------------------------
// Skelett
// ---------------------------------------------------------------------------

/** Seitenansicht. Fehlende Werte der "fernen" Seite (F) übernehmen die nahe Seite (N). */
function sideSkeleton(p: Pose): Skeleton {
  const hip: Pt = [0, 0];
  const shoulder = add(hip, vec(p.torso, L.torso * (p.torsoScale ?? 1) + (p.shrug ?? 0)));
  const headDir = p.head ?? p.torso;
  const neck = add(shoulder, vec(headDir, L.neck));
  const head = add(neck, vec(headDir, L.head));
  const limb = (a: number | undefined, f: number | undefined, ua = 1, fa = 1) => {
    const elbow = add(shoulder, vec(a, L.ua * ua));
    return { elbow, hand: add(elbow, vec(f, L.fa * fa)) };
  };
  const leg = (t: number | undefined, s: number | undefined, ft: number | undefined, th = 1, sh = 1) => {
    const knee = add(hip, vec(t, L.th * th));
    const ankle = add(knee, vec(s, L.sh * sh));
    return { knee, ankle, toe: add(ankle, vec(ft, L.ft)) };
  };
  const armN = limb(p.aN, p.fN, p.uaN, p.faN);
  const armF = limb(p.aF ?? p.aN, p.fF ?? p.fN, p.uaF ?? p.uaN, p.faF ?? p.faN);
  const legN = leg(p.tN, p.sN, p.ftN ?? 90, p.thN, p.shN);
  const legF = leg(p.tF ?? p.tN, p.sF ?? p.sN, p.ftF ?? p.ftN ?? 90, p.thF ?? p.thN, p.shF ?? p.shN);
  return {
    hip, shoulder, neck, head,
    elbowN: armN.elbow, handN: armN.hand, elbowF: armF.elbow, handF: armF.hand,
    kneeN: legN.knee, ankleN: legN.ankle, toeN: legN.toe,
    kneeF: legF.knee, ankleF: legF.ankle, toeF: legF.toe,
  };
}

/** Frontansicht: rechte Seite (R) = Bildschirm rechts, linke Seite (L) gespiegelt. Winkel = "nach außen". */
function frontSkeleton(p: Pose): Skeleton {
  const hip: Pt = [0, 0];
  const shoulder = add(hip, vec(180 + (p.lean ?? 0), L.torso * (p.torsoScale ?? 1) + (p.shrug ?? 0)));
  const up = 180 + (p.head ?? p.lean ?? 0);
  const neck = add(shoulder, vec(up, L.neck));
  const head = add(neck, vec(up, L.head));
  const mirror = (deg: number | undefined, len: number, side: number): Pt => {
    const [x, y] = vec(deg, len);
    return [side * x, y];
  };
  const sw = 13; // halbe Schulterbreite
  const hw = 8;  // halbe Hüftbreite
  const shR = add(shoulder, [sw, 2]);
  const shL = add(shoulder, [-sw, 2]);
  const hipR = add(hip, [hw, 0]);
  const hipL = add(hip, [-hw, 0]);
  const thigh = L.th * (p.thighScale ?? 1);
  const arm = (s: Pt, a: number | undefined, f: number | undefined, side: number, ua = 1, fa = 1) => {
    const elbow = add(s, mirror(a, L.ua * ua, side));
    return { elbow, hand: add(elbow, mirror(f, L.fa * fa, side)) };
  };
  const leg = (h: Pt, t: number | undefined, sh: number | undefined, side: number, th = 1, shs = 1) => {
    const knee = add(h, mirror(t, thigh * th, side));
    const ankle = add(knee, mirror(sh, L.sh * shs, side));
    return { knee, ankle, toe: add(ankle, [side * 4, 0]) };
  };
  const aR = arm(shR, p.aR, p.fR ?? p.aR, 1, p.uaN, p.faN);
  const aL = arm(shL, p.aL ?? p.aR, p.fL ?? p.fR ?? p.aL ?? p.aR, -1, p.uaF ?? p.uaN, p.faF ?? p.faN);
  const lR = leg(hipR, p.tR ?? 4, p.sR ?? 0, 1, p.thN, p.shN);
  const lL = leg(hipL, p.tL ?? p.tR ?? 4, p.sL ?? p.sR ?? 0, -1, p.thF ?? p.thN, p.shF ?? p.shN);
  return {
    hip, shoulder, neck, head, shR, shL, hipR, hipL,
    elbowN: aR.elbow, handN: aR.hand, elbowF: aL.elbow, handF: aL.hand,
    kneeN: lR.knee, ankleN: lR.ankle, toeN: lR.toe,
    kneeF: lL.knee, ankleF: lL.ankle, toeF: lL.toe,
  };
}

/** Punkt eines Skeletts nach Name (inkl. abgeleiteter Punkte). */
function point(s: Skeleton, name: string): Pt {
  switch (name) {
    case 'ankleMid': return mid(s.ankleN, s.ankleF);
    case 'handMid': return mid(s.handN, s.handF);
    case 'kneeMid': return mid(s.kneeN, s.kneeF);
    default: return s[name];
  }
}

function translate(s: Skeleton, dx: number, dy: number): Skeleton {
  const out: Skeleton = {};
  for (const [k, v] of Object.entries(s)) out[k] = [v[0] + dx, v[1] + dy];
  return out;
}

/** Verschiebt das Skelett so, dass der Ankerpunkt auf `at` liegt. "lowest" = tiefster Punkt auf Bodenhöhe. */
function anchorSkeleton(s: Skeleton, anchor: Anchor, at: Pt): Skeleton {
  if (anchor === 'lowest') {
    // Der Kopf ist ein Kreis (Radius 8), alles andere eine Linie
    const maxY = Math.max(...Object.entries(s).map(([k, p]) => p[1] + (k === 'head' ? L.head : 4)));
    return translate(s, at[0] - s.hip[0], at[1] - maxY);
  }
  if (anchor === 'ground') {
    // Füße/Zehen auf den Boden, horizontal an der Fußmitte ausrichten
    const feet = [s.ankleN, s.ankleF, s.toeN, s.toeF];
    const maxY = Math.max(...feet.map((p) => p[1])) + 3;
    const fx = mid(s.ankleN, s.ankleF)[0];
    return translate(s, at[0] - fx, at[1] - maxY);
  }
  const p = point(s, anchor);
  return translate(s, at[0] - p[0], at[1] - p[1]);
}

/** Fehlende Werte einer Pose auflösen - nur so sind zwei Keyframes vergleichbar (sonst springt oder steht die Figur). */
function resolvePose(p: Pose, front: boolean): Pose {
  const scales = { uaN: p.uaN ?? 1, faN: p.faN ?? 1, thN: p.thN ?? 1, shN: p.shN ?? 1, torsoScale: p.torsoScale ?? 1 };
  const common: Pose = {
    ...scales, uaF: p.uaF ?? scales.uaN, faF: p.faF ?? scales.faN, thF: p.thF ?? scales.thN, shF: p.shF ?? scales.shN,
    shrug: p.shrug ?? 0, bend: p.bend ?? 0,
  };
  if (front) {
    const fR = p.fR ?? p.aR;
    const [tR, sR, lean] = [p.tR ?? 4, p.sR ?? 0, p.lean ?? 0];
    return {
      ...common, lean, head: p.head ?? lean, thighScale: p.thighScale ?? 1,
      aR: p.aR, fR, aL: p.aL ?? p.aR, fL: p.fL ?? p.fR ?? p.aL ?? p.aR, tR, sR, tL: p.tL ?? tR, sL: p.sL ?? sR,
    };
  }
  const ftN = p.ftN ?? 90;
  return {
    ...common, torso: p.torso, head: p.head ?? p.torso, aN: p.aN, fN: p.fN, aF: p.aF ?? p.aN, fF: p.fF ?? p.fN,
    tN: p.tN, sN: p.sN, tF: p.tF ?? p.tN, sF: p.sF ?? p.sN, ftN, ftF: p.ftF ?? ftN,
  };
}

const PIN_CHAINS: Record<PinName, { root: [string, string]; joint: string; end: string; tip?: string }> = {
  handN: { root: ['shoulder', 'shR'], joint: 'elbowN', end: 'handN' },
  handF: { root: ['shoulder', 'shL'], joint: 'elbowF', end: 'handF' },
  ankleN: { root: ['hip', 'hipR'], joint: 'kneeN', end: 'ankleN', tip: 'toeN' },
  ankleF: { root: ['hip', 'hipL'], joint: 'kneeF', end: 'ankleF', tip: 'toeF' },
};

/** Hand/Fuß auf einen festen Punkt setzen; Ellbogen/Knie knickt auf die Seite, die die Pose vorgibt. */
function applyPins(s: Skeleton, motion: Motion, phase: number): Skeleton {
  const out = { ...s };
  for (const [name, pin] of Object.entries(motion.pins ?? {}) as [PinName, NonNullable<Motion['pins']>[PinName]][]) {
    const target = typeof pin === 'function' ? pin(out, phase) : pin;
    if (!target) continue;
    const { root, joint, end, tip } = PIN_CHAINS[name];
    const [r, j, e] = [out[motion.view === 'front' ? root[1] : root[0]], out[joint], out[end]];
    const [l1, l2] = [Math.hypot(j[0] - r[0], j[1] - r[1]), Math.hypot(e[0] - j[0], e[1] - j[1])];
    const [dx, dy] = [target[0] - r[0], target[1] - r[1]];
    const dist = Math.hypot(dx, dy) || 1;
    const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 0.1), l1 + l2);
    const [ux, uy] = [dx / dist, dy / dist];
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = motion.pinSide?.[name] ?? (ux * (j[1] - r[1]) - uy * (j[0] - r[0]) >= 0 ? 1 : -1);
    const hand: Pt = [r[0] + ux * d, r[1] + uy * d];
    out[joint] = [r[0] + ux * along - uy * off * side, r[1] + uy * along + ux * off * side];
    if (tip) out[tip] = [out[tip][0] + hand[0] - e[0], out[tip][1] + hand[1] - e[1]];
    out[end] = hand;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bewegungen
// ---------------------------------------------------------------------------

// ---- Haltepunkte für pins ----
/** Hand am Kopf (Crunch, Seilzug). */
const headHand: Pin = (s) => add(s.head, [2, -7]);
/** Hand auf fester Höhe über dem Boden, waagerecht frei. */
const floorHand = (h: number): Pin => (s) => [s.handN[0], GROUND - h];
/** 0 -> 1 -> 0 über einen Zyklus, im Takt der Keyframes. */
const wave = (phase: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
const twistHands: Pin = (_s, phase) => [CX + 34 * Math.cos(2 * Math.PI * phase), G - 22];
const chopHands: Pin = (_s, phase) => {
  // Bogen unter der Schulter durch (nicht an ihr vorbei): von oben links zur rechten Hüfte
  const p = wave(phase);
  const [a, c, b] = [(1 - p) ** 2, 2 * p * (1 - p), p * p];
  return [CX - 36 * a - 34 * c + 36 * b, G - 126 * a - 88 * c - 62 * b];
};
const bikeBar: Pin = (s) => add(s.hip, [60, -22]);
const pedal = (offset: number): Pin => (s, phase) => {
  const a = 2 * Math.PI * (phase + offset);
  return add(s.hip, [22 + 12 * Math.sin(a), 42 - 12 * Math.cos(a)]);
};
/** Hand nur in einem Teil des Zyklus festhalten, weich ein- und ausgeblendet. */
const holdDuring = (target: Pt, from: number, to: number, fade = 0.08): Pin => (s, phase) => {
  const w = Math.max(0, Math.min(1, (phase - from + fade) / fade, (to + fade - phase) / fade));
  const e = ease(w);
  return [lerp(s.handN[0], target[0], e), lerp(s.handN[1], target[1], e)];
};

/**
 * Bewegungsmuster. Felder:
 *   view: 'side' | 'front'      anchor: Ankerpunkt (siehe anchorSkeleton)      at: Zielposition des Ankers
 *   duration: ms für einen Zyklus      frames: Posen (Frame-Feld `at` überschreibt die Ankerposition)
 *   props: Geräte (barbell, dumbbell, bench, bar, cable, box, ...)      snap: letzter -> erster Frame ohne Übergang
 */
const BASE_MOTIONS: Record<string, Motion> = {
  squat: {
    label: 'Squat', duration: 2600, anchor: 'ground', at: GROUND_AT, props: ['barbellBack'],
    frames: [
      pose({ torso: 176, aN: -60, fN: 165, aF: -55, fF: 160 }),
      pose({ torso: 138, aN: -95, fN: 130, aF: -90, fF: 125, tN: 88, sN: -28, tF: 84, sF: -26 }),
    ],
  },
  gobletSquat: {
    label: 'Goblet squat', duration: 2600, anchor: 'ground', at: GROUND_AT, props: ['dumbbellChest'],
    frames: [
      pose({ torso: 178, aN: 20, fN: 160, aF: 15, fF: 155 }),
      pose({ torso: 145, aN: 60, fN: 175, aF: 55, fF: 170, tN: 90, sN: -25, tF: 86, sF: -24 }),
    ],
  },
  deadlift: {
    label: 'Deadlift', duration: 2800, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ torso: 118, aN: 2, fN: 2, aF: -2, fF: -2, tN: 62, sN: -18, tF: 58, sF: -16 }),
      pose({ torso: 180, aN: 2, fN: 2, aF: -2, fF: -2 }),
    ],
  },
  rdl: {
    label: 'Hip hinge', duration: 2800, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ torso: 180, aN: 2, fN: 2, aF: -2, fF: -2 }),
      // Hüfte weit nach hinten, die Stange bleibt an den Schienbeinen
      pose({ torso: 108, aN: -16, fN: -16, aF: -19, fF: -19, tN: 34, sN: -4, tF: 31, sF: -4 }),
    ],
  },
  bench: {
    label: 'Bench press', duration: 2400, anchor: 'hip', at: [132, G - 40], props: ['bench', 'barbell'],
    frames: [
      { torso: -90, head: -95, aN: 180, fN: 180, aF: 176, fF: 176, tN: 80, sN: 2, tF: 78, sF: 2 },
      { torso: -90, head: -95, aN: 68, fN: 180, aF: 64, fF: 178, tN: 80, sN: 2, tF: 78, sF: 2 },
    ],
  },
  inclineBench: {
    label: 'Incline press', duration: 2400, anchor: 'hip', at: [128, G - 42], props: ['benchIncline', 'barbell'],
    frames: [
      { torso: -125, head: -130, aN: 168, fN: 168, aF: 164, fF: 164, tN: 80, sN: 2, tF: 78, sF: 2 },
      { torso: -125, head: -130, aN: 75, fN: 172, aF: 71, fF: 170, tN: 80, sN: 2, tF: 78, sF: 2 },
    ],
  },
  dbBench: {
    label: 'Dumbbell press', duration: 2400, anchor: 'hip', at: [132, G - 40], props: ['bench', 'dumbbells'],
    frames: [
      { torso: -90, head: -95, aN: 180, fN: 180, aF: 176, fF: 176, tN: 80, sN: 2, tF: 78, sF: 2 },
      { torso: -90, head: -95, aN: 72, fN: 178, aF: 68, fF: 176, tN: 80, sN: 2, tF: 78, sF: 2 },
    ],
  },
  skullCrusher: {
    label: 'Skull crusher', duration: 2400, anchor: 'hip', at: [132, G - 40], props: ['bench', 'dumbbells'],
    frames: [
      { torso: -90, head: -95, aN: 190, fN: 190, aF: 186, fF: 186, tN: 80, sN: 2, tF: 78, sF: 2 },
      { torso: -90, head: -95, aN: 192, fN: 280, aF: 188, fF: 276, tN: 80, sN: 2, tF: 78, sF: 2 },
    ],
  },
  ohp: {
    label: 'Overhead press', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ aN: 38, fN: 178, aF: 34, fF: 176 }),
      pose({ aN: 178, fN: 178, aF: 174, fF: 174 }),
    ],
  },
  dbPress: {
    label: 'Dumbbell press', duration: 2400, anchor: 'hip', at: [CX - 14, G - 37], props: ['machineSeat', 'dumbbells'],
    frames: [
      { torso: 182, aN: 40, fN: 178, aF: 36, fF: 176, tN: 88, sN: -2, tF: 86, sF: -4 },
      { torso: 182, aN: 176, fN: 178, aF: 172, fF: 174, tN: 88, sN: -2, tF: 86, sF: -4 },
    ],
  },
  row: {
    label: 'Bent-over row', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ torso: 118, aN: 4, fN: 4, aF: 0, fF: 0, tN: 30, sN: -12, tF: 26, sF: -12 }),
      pose({ torso: 118, aN: -62, fN: 2, aF: -66, fF: -2, tN: 30, sN: -12, tF: 26, sF: -12 }),
    ],
  },
  dbRow: {
    label: 'Dumbbell row', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      pose({ torso: 115, aN: 4, fN: 4, aF: 0, fF: 0, tN: 30, sN: -12, tF: 26, sF: -12 }),
      pose({ torso: 115, aN: -62, fN: 2, aF: -66, fF: -2, tN: 30, sN: -12, tF: 26, sF: -12 }),
    ],
  },
  pullup: {
    label: 'Pull-up', duration: 2600, anchor: 'handN', at: [CX + 6, 24], props: ['pullBar'],
    frames: [
      pose({ aN: 176, fN: 176, aF: 172, fF: 172, tN: 8, sN: -22, tF: 4, sF: -26 }),
      pose({ aN: 48, fN: 172, aF: 44, fF: 168, tN: 14, sN: -24, tF: 10, sF: -28 }),
    ],
  },
  pulldown: {
    label: 'Lat pulldown', duration: 2400, anchor: 'hip', at: [CX - 6, G - 40], props: ['seat', 'cableTop'],
    frames: [
      pose({ torso: 190, aN: 172, fN: 172, aF: 168, fF: 168, tN: 90, sN: 2, tF: 86, sF: 2 }),
      pose({ torso: 194, aN: 30, fN: 170, aF: 26, fF: 166, tN: 90, sN: 2, tF: 86, sF: 2 }),
    ],
  },
  curl: {
    label: 'Biceps curl', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      pose({ aN: 6, fN: 6, aF: 2, fF: 2 }),
      pose({ aN: 12, fN: 150, aF: 8, fF: 146 }),
    ],
  },
  barbellCurl: {
    label: 'Barbell curl', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ aN: 6, fN: 6, aF: 2, fF: 2 }),
      pose({ aN: 12, fN: 150, aF: 8, fF: 146 }),
    ],
  },
  pushdown: {
    label: 'Triceps pushdown', duration: 2000, anchor: 'ground', at: [CX - 10, GROUND], props: ['cableHigh'],
    frames: [
      pose({ torso: 172, aN: 8, fN: 112, aF: 4, fF: 108 }),
      pose({ torso: 172, aN: 8, fN: 4, aF: 4, fF: 0 }),
    ],
  },
  overheadExt: {
    label: 'Overhead extension', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['dumbbellOne'],
    frames: [
      pose({ aN: 172, fN: 176, aF: 168, fF: 172 }),
      pose({ aN: 170, fN: 300, aF: 166, fF: 296 }),
    ],
  },
  frontRaise: {
    label: 'Front raise', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      pose({ aN: 6, fN: 8, aF: 2, fF: 4 }),
      pose({ aN: 92, fN: 94, aF: 88, fF: 90 }),
    ],
  },
  shrug: {
    label: 'Shrug', duration: 1600, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      pose({ aN: 2, fN: 2, aF: -2, fF: -2 }),
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, shrug: 10 }),
    ],
  },
  facePull: {
    label: 'Face pull', duration: 2200, anchor: 'ground', at: [CX - 14, GROUND], props: ['cableFront'],
    frames: [
      // Der Ellbogen geht zur Seite (Oberarm verkürzt) und bleibt auf Schulterhöhe, die Hand kommt neben das Gesicht
      pose({ torso: 184, aN: 92, fN: 94, aF: 88, fF: 90, uaN: 1, uaF: 1 }),
      pose({ torso: 184, aN: 92, fN: 148, aF: 88, fF: 144, uaN: -0.2, uaF: -0.2 }),
    ],
  },
  straightArm: {
    label: 'Straight-arm pulldown', duration: 2200, anchor: 'ground', at: [CX - 14, GROUND], props: ['cableFrontHigh'],
    frames: [
      pose({ torso: 160, aN: 132, fN: 132, aF: 128, fF: 128, tN: 14, sN: -6, tF: 10, sF: -6 }),
      pose({ torso: 160, aN: 6, fN: 6, aF: 2, fF: 2, tN: 14, sN: -6, tF: 10, sF: -6 }),
    ],
  },
  cableRow: {
    label: 'Seated row', duration: 2400, anchor: 'hip', at: [CX - 20, G - 22], props: ['floorSeat', 'cableFrontLow'],
    frames: [
      { torso: 174, aN: 80, fN: 82, aF: 76, fF: 78, tN: 82, sN: 70, tF: 78, sF: 68, ftN: 170, ftF: 170 },
      { torso: 182, aN: -40, fN: 80, aF: -44, fF: 76, tN: 82, sN: 70, tF: 78, sF: 68, ftN: 170, ftF: 170 },
    ],
  },
  lunge: {
    label: 'Lunge', duration: 2600, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, tN: 40, sN: 4, tF: -36, sF: -49, ftF: 20 }),
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, tN: 72, sN: 4, tF: -6, sF: -91, ftF: 20 }),
    ],
  },
  calfRaise: {
    label: 'Calf raise', duration: 1600, anchor: 'toeN', at: [CX + 10, G - 15], props: ['calfStep'],
    frames: [
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, ftN: 122, ftF: 122 }),
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, ftN: 40, ftF: 40 }),
    ],
  },
  hipThrust: {
    label: 'Hip thrust', duration: 2400, anchor: 'shoulder', at: [76, G - 46], props: ['benchLow', 'barbellHip'],
    frames: [
      { torso: -128, head: -110, aN: 30, fN: 101, tN: 118, sN: 24, tF: 116, sF: 24 },
      { torso: -92, head: -100, aN: 83, fN: 119, tN: 77, sN: 0, tF: 75, sF: 0 },
    ],
  },
  bridge: {
    label: 'Glute bridge', duration: 2200, anchor: 'shoulder', at: [86, G - 10], props: [],
    frames: [
      { torso: -92, head: -92, aN: 92, fN: 92, tN: 137, sN: 0, tF: 133, sF: 0 },
      { torso: -60, head: -70, aN: 104, fN: 92, tN: 92, sN: -6, tF: 88, sF: -6 },
    ],
  },
  plank: {
    label: 'Plank', duration: 3000, anchor: 'lowest', at: [CX + 10, GROUND], props: [],
    frames: [
      { torso: 97, head: 100, aN: 2, fN: 90, aF: -2, fF: 88, tN: -83, sN: -83, tF: -84, sF: -84, ftN: 0, ftF: 0 },
      { torso: 99, head: 102, aN: 2, fN: 90, aF: -2, fF: 88, tN: -81, sN: -81, tF: -82, sF: -82, ftN: 0, ftF: 0 },
    ],
  },
  pushup: {
    label: 'Push-up', duration: 2200, anchor: 'toeN', at: [38, GROUND - 3], props: [],
    pins: { handN: [150, GROUND - 3], handF: [148, GROUND - 3] },
    frames: [
      { torso: 110, head: 113, aN: -5, fN: 5, tN: -70, sN: -70, tF: -70, sF: -70, ftN: -5 },
      { torso: 97, head: 100, aN: -55, fN: 12, tN: -83, sN: -83, tF: -83, sF: -83, ftN: -5 },
    ],
  },
  crunch: {
    label: 'Crunch', duration: 2200, anchor: 'hip', at: [CX + 10, G - 8], props: [],
    pins: { handN: headHand, handF: headHand },
    frames: [
      { torso: -89, head: -92, aN: 170, fN: 250, tN: 135, sN: 22, tF: 131, sF: 22 },
      { torso: -112, head: -136, aN: 160, fN: 250, tN: 135, sN: 22, tF: 131, sF: 22, bend: 6 },
    ],
  },
  cableCrunch: {
    label: 'Cable crunch', duration: 2400, anchor: 'kneeN', at: [CX + 4, GROUND - 4], props: ['cableHigh'],
    pins: { handN: headHand, handF: headHand },
    frames: [
      { torso: 172, head: 165, aN: 60, fN: 170, tN: 8, sN: -90, tF: 6, sF: -90, ftN: -90 },
      { torso: 118, head: 80, aN: 40, fN: 120, tN: 14, sN: -90, tF: 12, sF: -90, ftN: -90, bend: 9 },
    ],
  },
  abWheel: {
    label: 'Ab wheel', duration: 3000, anchor: 'kneeN', at: [58, GROUND - 4], props: ['wheel'],
    pins: { handN: floorHand(11), handF: floorHand(11) },
    frames: [
      { torso: 120, head: 118, aN: 6, fN: 6, tN: 8, sN: -90, tF: 6, sF: -90, ftN: -90, bend: 4 },
      { torso: 108, head: 106, aN: 66, fN: 66, tN: -58, sN: -90, tF: -60, sF: -90, ftN: -90 },
    ],
  },
  legRaise: {
    label: 'Hanging leg raise', duration: 2600, anchor: 'handN', at: [CX - 8, 20], props: ['pullBar'],
    frames: [
      pose({ aN: 178, fN: 178, aF: 174, fF: 174, tN: 4, sN: 2, tF: 0, sF: -2 }),
      pose({ torso: 184, aN: 178, fN: 178, aF: 174, fF: 174, tN: 90, sN: 92, tF: 86, sF: 88 }),
    ],
  },
  dip: {
    label: 'Dip', duration: 2400, anchor: 'handN', at: [CX + 4, G - 74], props: ['dipBars'],
    frames: [
      pose({ torso: 176, aN: 4, fN: 4, aF: 0, fF: 0, tN: 14, sN: -40, tF: 10, sF: -44 }),
      pose({ torso: 166, aN: -72, fN: 14, aF: -76, fF: 10, tN: 20, sN: -40, tF: 16, sF: -44 }),
    ],
  },
  nordic: {
    label: 'Nordic curl', duration: 3200, anchor: 'kneeN', at: [CX - 34, GROUND - 3], props: ['anchorPad'],
    frames: [
      { torso: 180, head: 180, aN: 40, fN: 120, aF: 36, fF: 116, tN: 0, sN: -90, tF: -2, sF: -90, ftN: -90, ftF: -90 },
      { torso: 118, head: 122, aN: 70, fN: 80, aF: 66, fF: 76, tN: -62, sN: -90, tF: -64, sF: -90, ftN: -90, ftF: -90 },
    ],
  },
  sprint: {
    label: 'Sprint', duration: 760, anchor: 'lowest', at: [CX, GROUND],
    frames: (() => {
      const a = pose({ torso: 165, aN: -50, fN: 40, aF: 55, fF: 140, tN: 70, sN: -12, tF: -32, sF: -70, ftN: 100, ftF: 20 });
      const b = pose({ torso: 165, aN: 5, fN: 90, aF: -5, fF: 80, tN: 15, sN: -40, tF: -5, sF: -10, ftN: 90, ftF: 60 });
      return [a, b, swapSides(a), swapSides(b)];
    })(),
  },
  shuttle: {
    label: 'Shuttle / COD', duration: 760, anchor: 'lowest', at: [CX, GROUND], props: ['cones'],
    frames: (() => {
      const a = pose({ torso: 160, aN: -50, fN: 40, aF: 55, fF: 140, tN: 70, sN: -12, tF: -32, sF: -70, ftN: 100, ftF: 20 });
      const b = pose({ torso: 160, aN: 5, fN: 90, aF: -5, fF: 80, tN: 15, sN: -40, tF: -5, sF: -10, ftN: 90, ftF: 60 });
      return [a, b, swapSides(a), swapSides(b)];
    })(),
  },
  ladder: {
    label: 'Agility ladder', duration: 480, anchor: 'lowest', at: [CX, GROUND], props: ['ladder'],
    frames: (() => {
      const a = pose({ torso: 170, aN: -30, fN: 60, aF: 30, fF: 120, tN: 50, sN: -20, tF: -8, sF: -20, ftN: 95, ftF: 60 });
      return [a, swapSides(a)];
    })(),
  },
  jumpRope: {
    label: 'Jump rope', duration: 700, anchor: 'ground', at: GROUND_AT, props: ['rope'],
    frames: [
      pose({ aN: 25, fN: 75, aF: 20, fF: 70, tN: 10, sN: -10, tF: 6, sF: -10, ftN: 60, ftF: 60, at: [CX, GROUND] }),
      pose({ aN: 25, fN: 75, aF: 20, fF: 70, tN: 4, sN: -4, tF: 0, sF: -4, ftN: 45, ftF: 45, at: [CX, GROUND - 10] }),
    ],
  },
  rowing: {
    label: 'Rowing machine', duration: 2400, anchor: 'ankleN', at: [CX + 40, GROUND - 16], props: ['rower'],
    frames: [
      { torso: 150, head: 155, aN: 92, fN: 92, aF: 88, fF: 88, tN: 128, sN: 20, tF: 124, sF: 18, ftN: 170, ftF: 170 },
      { torso: 200, head: 192, aN: -40, fN: 80, aF: -44, fF: 76, tN: 88, sN: 88, tF: 86, sF: 86, ftN: 170, ftF: 170 },
    ],
  },
  cycling: {
    label: 'Cycling', duration: 900, anchor: 'hip', at: [CX - 22, G - 74], props: ['bike'],
    pins: { handN: bikeBar, handF: bikeBar, ankleN: pedal(0), ankleF: pedal(0.5) },
    frames: [{ torso: 148, head: 142, aN: 60, fN: 80, tN: 80, sN: 0, tF: 80, sF: 0, ftN: 90 }],
  },
  jump: {
    label: 'Vertical jump', duration: 1800, anchor: 'ground', at: GROUND_AT,
    frames: [
      pose({ at: [CX, GROUND] }),
      pose({ torso: 140, aN: -60, fN: -50, aF: -64, fF: -54, tN: 75, sN: -25, tF: 71, sF: -25, at: [CX, GROUND] }),
      pose({ aN: 150, fN: 160, aF: 146, fF: 156, tN: 2, sN: -2, tF: -2, sF: -2, ftN: 30, ftF: 30, at: [CX, GROUND - 15] }),
      pose({ torso: 150, aN: 40, fN: 80, aF: 36, fF: 76, tN: 60, sN: -20, tF: 56, sF: -20, at: [CX, GROUND] }),
    ],
  },
  boxJump: {
    label: 'Box jump', duration: 2200, anchor: 'ground', at: [70, GROUND], props: ['box'], snap: true,
    frames: [
      pose({ at: [70, GROUND] }),
      pose({ torso: 140, aN: -60, fN: -50, aF: -64, fF: -54, tN: 75, sN: -25, tF: 71, sF: -25, at: [70, GROUND] }),
      pose({ aN: 160, fN: 170, aF: 156, fF: 166, tN: 80, sN: -10, tF: 76, sF: -10, at: [118, GROUND - 52] }),
      pose({ torso: 150, aN: 40, fN: 80, aF: 36, fF: 76, tN: 70, sN: -25, tF: 66, sF: -25, at: [150, GROUND - 36] }),
      pose({ at: [150, GROUND - 36] }),
    ],
  },
  broadJump: {
    label: 'Broad jump', duration: 2000, anchor: 'ground', at: [50, GROUND], snap: true,
    frames: [
      pose({ at: [50, GROUND] }),
      pose({ torso: 135, aN: -70, fN: -60, aF: -74, fF: -64, tN: 75, sN: -25, tF: 71, sF: -25, at: [50, GROUND] }),
      pose({ torso: 150, aN: 150, fN: 160, aF: 146, fF: 156, tN: 40, sN: -30, tF: 36, sF: -30, at: [110, GROUND - 26] }),
      pose({ torso: 145, aN: 70, fN: 90, aF: 66, fF: 86, tN: 80, sN: -20, tF: 76, sF: -20, at: [168, GROUND] }),
      pose({ at: [168, GROUND] }),
    ],
  },
  wallBall: {
    label: 'Med ball throw', duration: 2200, anchor: 'ground', at: [CX - 16, GROUND], props: ['ball', 'wall'],
    frames: [
      pose({ aN: 40, fN: 165, aF: 36, fF: 161 }),
      pose({ torso: 145, aN: 60, fN: 170, aF: 56, fF: 166, tN: 85, sN: -25, tF: 81, sF: -25 }),
      pose({ aN: 165, fN: 168, aF: 161, fF: 164, ftN: 60, ftF: 60 }),
    ],
  },
  legExtension: {
    label: 'Leg extension', duration: 2200, anchor: 'hip', at: [CX - 14, G - 46], props: ['machineSeat'],
    frames: [
      { torso: 184, aN: 40, fN: 5, tN: 88, sN: 6, tF: 86, sF: 4 },
      { torso: 184, aN: 40, fN: 5, tN: 88, sN: 84, tF: 86, sF: 82 },
    ],
  },
  legCurl: {
    label: 'Leg curl', duration: 2200, anchor: 'hip', at: [CX - 14, G - 46], props: ['machineSeat'],
    frames: [
      { torso: 186, aN: 40, fN: 5, tN: 88, sN: 82, tF: 86, sF: 80 },
      { torso: 186, aN: 40, fN: 5, tN: 88, sN: -8, tF: 86, sF: -10 },
    ],
  },
  legPress: {
    label: 'Leg press', duration: 2400, anchor: 'hip', at: [74, G - 30], props: ['pressSeat', 'platform'],
    frames: [
      { torso: 232, head: 222, aN: 120, fN: 60, tN: 162, sN: 52, tF: 158, sF: 50, ftN: 150, ftF: 150 },
      { torso: 232, head: 222, aN: 120, fN: 60, tN: 128, sN: 120, tF: 124, sF: 116, ftN: 150, ftF: 150 },
    ],
  },
  // ---- Frontansicht ----
  lateralRaise: {
    label: 'Lateral raise', view: 'front', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      { aR: 8, fR: 10, tR: 3, sR: 0 },
      { aR: 88, fR: 92, tR: 3, sR: 0 },
    ],
  },
  rearDelt: {
    // Vorgebeugt, Blick von vorn: Rumpf verkürzt, Kopf vor der Brust
    label: 'Rear delt fly', view: 'front', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      { torsoScale: 0.42, aR: -4, fR: -8, tR: 9, sR: -5 },
      { torsoScale: 0.42, aR: 84, fR: 88, tR: 9, sR: -5 },
    ],
  },
  fly: {
    label: 'Chest fly', view: 'front', duration: 2400, anchor: 'hip', at: [CX, G - 46], props: ['frontSeat'],
    frames: [
      // Arme bleiben auf Brusthöhe und kommen nach vorn: Glieder verkürzen sich, der Unterarm klappt nicht nach unten
      { aR: 88, fR: 94, uaN: 1, faN: 1, tR: 30, sR: -20, thighScale: 0.45 },
      { aR: 86, fR: 94, uaN: 0.5, faN: -0.85, tR: 30, sR: -20, thighScale: 0.45 },
    ],
  },
  abduction: {
    label: 'Hip abduction', view: 'front', duration: 2200, anchor: 'hip', at: [CX, G - 50], props: ['frontSeat'],
    frames: [
      { aR: 22, fR: 6, tR: 12, sR: 2, thighScale: 0.45 },
      { aR: 22, fR: 6, tR: 52, sR: 26, thighScale: 0.45 },
    ],
  },
  adduction: {
    label: 'Hip adduction', view: 'front', duration: 2200, anchor: 'hip', at: [CX, G - 50], props: ['frontSeat'],
    frames: [
      { aR: 22, fR: 6, tR: 52, sR: 26, thighScale: 0.45 },
      { aR: 22, fR: 6, tR: 12, sR: 2, thighScale: 0.45 },
    ],
  },
  twist: {
    // Sitz am Boden, Füße vorn; beide Hände führen den Ball von einer Hüfte zur anderen
    label: 'Rotation', view: 'front', duration: 2200, anchor: 'hip', at: [CX, G - 8], props: ['ballFront'],
    pins: { handN: twistHands, handF: twistHands },
    frames: [
      { lean: -7, aR: 40, fR: 60, aL: 40, fL: -60, tR: 138, sR: 8, thighScale: 0.6, shN: 0.52 },
      { lean: 7, aR: 40, fR: -60, aL: 40, fL: 60, tR: 138, sR: 8, thighScale: 0.6, shN: 0.52 },
    ],
  },
  woodchop: {
    label: 'Woodchopper', view: 'front', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['cableChop'],
    pins: { handN: chopHands, handF: chopHands }, pinSide: { handN: -1, handF: 1 },
    frames: (() => {
      // Vor der Brust zeigen die Arme zum Betrachter: verkürzt zeichnen, sonst klappen die Ellbogen um
      const middle = { lean: 0, aR: 80, fR: 90, aL: 80, fL: 50, tR: 14, sR: -4, uaN: 0.6, faN: 0.6, uaF: 0.6, faF: 0.6 };
      return [
        { lean: 8, aR: 120, fR: 150, aL: 130, fL: 160, tR: 14, sR: -4 }, middle,
        { lean: -8, aR: 40, fR: 30, aL: 30, fL: -60, tR: 14, sR: -4 }, middle,
      ];
    })(),
  },

  // ---------- v6: Geräte ----------
  seatedPress: {
    label: 'Shoulder press machine', duration: 2400, anchor: 'hip', at: [CX - 14, G - 37], props: ['machineSeat'],
    frames: [
      { torso: 182, aN: 40, fN: 178, aF: 36, fF: 176, tN: 88, sN: -2, tF: 86, sF: -4 },
      { torso: 182, aN: 176, fN: 178, aF: 172, fF: 174, tN: 88, sN: -2, tF: 86, sF: -4 },
    ],
  },
  seatedChestPress: {
    label: 'Chest press machine', duration: 2400, anchor: 'hip', at: [CX - 20, G - 37], props: ['machineSeat'],
    frames: [
      { torso: 182, aN: -32, fN: 88, aF: -36, fF: 84, tN: 88, sN: -2, tF: 86, sF: -4 },
      { torso: 182, aN: 92, fN: 92, aF: 88, fF: 88, tN: 88, sN: -2, tF: 86, sF: -4 },
    ],
  },
  kickback: {
    label: 'Glute kickback', duration: 2000, anchor: 'ankleN', at: [CX + 10, GROUND - 3], props: [],
    frames: [
      pose({ torso: 150, aN: 70, fN: 80, aF: 66, fF: 76, tN: 12, sN: -6, tF: 30, sF: -20 }),
      pose({ torso: 148, aN: 70, fN: 80, aF: 66, fF: 76, tN: 12, sN: -6, tF: -52, sF: -62, ftF: 0 }),
    ],
  },

  // ---------- v5: Prävention, Feld, Athletik ----------
  copenhagen: {
    // Seitstütz auf dem Unterarm, oberes Bein auf der Bank, unteres Bein kommt von unten an die Bank.
    label: 'Copenhagen adduction', duration: 2800, anchor: 'handN', at: [178, GROUND - 3], props: ['benchLow'],
    frames: [
      { torso: 66, head: 70, aN: 2, fN: 90, aF: 0, fF: 88, tN: -106, sN: -106, tF: -62, sF: -58, ftN: 180, ftF: 180 },
      { torso: 80, head: 84, aN: 2, fN: 90, aF: 0, fF: 88, tN: -100, sN: -100, tF: -96, sF: -96, ftN: 180, ftF: 180 },
    ],
  },
  balance: {
    label: 'Single-leg balance', duration: 3200, anchor: 'ankleN', at: [CX, GROUND - 3], props: ['ballFront'],
    frames: [
      pose({ torso: 178, aN: 60, fN: 100, aF: 56, fF: 96, tN: 4, sN: -2, tF: 62, sF: -24 }),
      pose({ torso: 174, aN: 72, fN: 108, aF: 68, fF: 104, tN: 8, sN: -6, tF: 74, sF: -12 }),
    ],
  },
  jog: {
    label: 'Run', duration: 900, anchor: 'lowest', at: [CX, GROUND],
    frames: (() => {
      const a = pose({ torso: 174, aN: -30, fN: 60, aF: 35, fF: 120, tN: 45, sN: -20, tF: -22, sF: -55, ftN: 95, ftF: 40 });
      const b = pose({ torso: 174, aN: 2, fN: 85, aF: -2, fF: 80, tN: 10, sN: -30, tF: -4, sF: -10, ftN: 90, ftF: 70 });
      return [a, b, swapSides(a), swapSides(b)];
    })(),
  },
  skip: {
    label: 'A-skip', duration: 1000, anchor: 'lowest', at: [CX, GROUND],
    frames: (() => {
      const a = pose({ torso: 178, aN: -45, fN: 45, aF: 60, fF: 150, tN: 92, sN: 2, tF: -4, sF: -6, ftN: 80, ftF: 70 });
      const b = pose({ torso: 178, aN: 2, fN: 80, aF: -2, fF: 76, tN: 20, sN: -6, tF: 2, sF: -2, ftN: 90, ftF: 80 });
      return [a, b, swapSides(a), swapSides(b)];
    })(),
  },
  lateralBound: {
    label: 'Lateral bound', view: 'front', duration: 1800, anchor: 'ground', at: GROUND_AT,
    frames: [
      { lean: 10, aR: 30, fR: 60, aL: -10, fL: 20, tR: 30, sR: -6, tL: 30, sL: 60, at: [CX - 42, GROUND] },
      { lean: 0, aR: 50, fR: 80, aL: 50, fL: 80, tR: 10, sR: 30, tL: 10, sL: 30, at: [CX, GROUND - 26] },
      { lean: -10, aR: -10, fR: 20, aL: 30, fL: 60, tR: 30, sR: 60, tL: 30, sL: -6, at: [CX + 42, GROUND] },
      { lean: 0, aR: 50, fR: 80, aL: 50, fL: 80, tR: 10, sR: 30, tL: 10, sL: 30, at: [CX, GROUND - 26] },
    ],
  },
  airSquat: {
    label: 'Bodyweight squat', duration: 2600, anchor: 'ground', at: GROUND_AT,
    frames: [
      pose({ torso: 178, aN: 4, fN: 4, aF: -4, fF: -4 }),
      pose({ torso: 142, aN: 88, fN: 92, aF: 84, fF: 88, tN: 90, sN: -25, tF: 86, sF: -24 }),
      pose({ torso: 180, aN: 4, fN: 4, aF: -4, fF: -4, ftN: 55, ftF: 55, at: [CX, GROUND - 5] }),
    ],
  },
  invertedRow: {
    // Fersen bleiben am Boden, die Hände an der festen Stange: der gerade Körper dreht sich um die Fersen.
    label: 'Inverted row', duration: 2400, anchor: 'ankleN', at: [40, GROUND - 4], props: ['rackBar'],
    pins: { handN: [146, G - 88], handF: [146, G - 88] },
    frames: [
      { torso: 109, head: 110, aN: 170, fN: 170, tN: -71, sN: -71, tF: -72, sF: -72, ftN: 160 },
      { torso: 125, head: 128, aN: 20, fN: 160, tN: -55, sN: -55, tF: -56, sF: -56, ftN: 160 },
    ],
  },
  hollow: {
    label: 'Hollow hold', duration: 3000, anchor: 'lowest', at: [CX, GROUND], props: [],
    frames: [
      { torso: -70, head: -62, aN: -100, fN: -100, aF: -102, fF: -102, tN: 106, sN: 106, tF: 105, sF: 105, ftN: 130, ftF: 130 },
      { torso: -64, head: -56, aN: -96, fN: -96, aF: -98, fF: -98, tN: 112, sN: 112, tF: 111, sF: 111, ftN: 136, ftF: 136 },
    ],
  },
  pallof: {
    label: 'Pallof press', duration: 2400, anchor: 'ground', at: [CX - 20, GROUND], props: ['cableFront'],
    frames: [
      pose({ torso: 178, aN: 22, fN: 150, aF: 18, fF: 146, tN: 14, sN: -10, tF: -8, sF: -14 }),
      pose({ torso: 178, aN: 88, fN: 90, aF: 84, fF: 86, tN: 14, sN: -10, tF: -8, sF: -14 }),
    ],
  },
  slRdl: {
    label: 'Single-leg RDL', duration: 3000, anchor: 'ankleN', at: [CX + 10, GROUND - 3], props: ['dumbbells'],
    frames: [
      pose({ torso: 180, aN: 2, fN: 2, aF: -2, fF: -2, tN: 4, sN: 0, tF: -12, sF: -24 }),
      pose({ torso: 98, aN: 2, fN: 2, aF: -2, fF: -2, tN: 14, sN: -4, tF: -84, sF: -86, ftF: 0 }),
    ],
  },
  stepUp: {
    label: 'Step-up', duration: 2800, anchor: 'ankleN', at: [146, GROUND - 39], props: ['box', 'dumbbells'],
    frames: [
      pose({ torso: 166, aN: 2, fN: 2, aF: -2, fF: -2, tN: 95, sN: -8, tF: -9, sF: -9, ftF: 80 }),
      pose({ torso: 180, aN: 2, fN: 2, aF: -2, fF: -2, tN: 2, sN: 0, tF: 20, sF: -40 }),
    ],
  },
  kbSwing: {
    label: 'Kettlebell swing', duration: 1600, anchor: 'ground', at: GROUND_AT, props: ['kettlebell'],
    frames: [
      pose({ torso: 112, aN: -22, fN: -26, aF: -26, fF: -30, tN: 26, sN: -12, tF: 22, sF: -12 }),
      pose({ torso: 182, aN: 88, fN: 90, aF: 84, fF: 86, tN: 2, sN: 0, tF: -2, sF: 0 }),
    ],
  },
  clean: {
    label: 'Power clean', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ torso: 120, aN: 2, fN: 2, aF: -2, fF: -2, tN: 62, sN: -18, tF: 58, sF: -16 }),
      pose({ torso: 150, aN: 6, fN: 6, aF: 2, fF: 2, tN: 30, sN: -10, tF: 26, sF: -10 }),
      pose({ torso: 186, head: 190, aN: 10, fN: 10, aF: 6, fF: 6, ftN: 50, ftF: 50, shrug: 3, at: [CX, GROUND - 6] }),
      pose({ torso: 172, aN: 96, fN: 220, aF: 92, fF: 216, tN: 50, sN: -20, tF: 46, sF: -20 }),
      pose({ torso: 180, aN: 96, fN: 220, aF: 92, fF: 216 }),
    ],
  },
  pushPress: {
    label: 'Push press', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['barbell'],
    frames: [
      pose({ aN: 38, fN: 178, aF: 34, fF: 176 }),
      pose({ torso: 176, aN: 38, fN: 178, aF: 34, fF: 176, tN: 34, sN: -14, tF: 30, sF: -14 }),
      pose({ aN: 178, fN: 178, aF: 174, fF: 174, ftN: 60, ftF: 60, at: [CX, GROUND - 4] }),
      pose({ aN: 178, fN: 178, aF: 174, fF: 174 }),
    ],
  },
  lateralLunge: {
    label: 'Lateral lunge', view: 'front', duration: 2600, anchor: 'ground', at: GROUND_AT,
    frames: [
      { aR: 14, fR: 60, aL: 14, fL: 60, tR: 22, sR: 22, tL: 22, sL: 22 },
      { lean: -8, aR: 30, fR: 80, aL: 30, fL: 80, tR: 74, sR: -4, tL: 52, sL: 52 },
    ],
  },
  deadBug: {
    label: 'Dead bug', duration: 3000, anchor: 'hip', at: [CX + 4, GROUND - 8], props: [],
    frames: (() => {
      const base = { torso: -90, head: -91, aN: 180, fN: 180, aF: 178, fF: 178, tN: 180, sN: 90, tF: 178, sF: 88, ftN: 180, ftF: 180 };
      return [base, { ...base, aN: 268, fN: 268, tF: 94, sF: 94, ftF: 150 }, base, { ...base, aF: 268, fF: 268, tN: 94, sN: 94, ftN: 150 }];
    })(),
  },

  // ---------- v9: bisher ohne Animation (Mobilität, Reha, Prävention, Fußball, Ausdauer) ----------
  wristCurl: {
    label: 'Wrist curl', duration: 1600, anchor: 'ground', at: [CX - 10, GROUND], props: ['seat', 'dumbbells'],
    frames: [
      pose({ torso: 140, head: 130, aN: -10, fN: 70, aF: -14, fF: 66, tN: 90, sN: 0, tF: 88, sF: 0 }),
      pose({ torso: 140, head: 130, aN: -10, fN: 112, aF: -14, fF: 108, tN: 90, sN: 0, tF: 88, sF: 0 }),
    ],
  },
  landminePress: {
    label: 'Landmine press', duration: 2400, anchor: 'ground', at: [CX - 20, GROUND], props: ['landmine'],
    frames: [
      pose({ torso: 172, aN: 12, fN: 168, aF: -20, fF: 20, tN: 18, sN: -2, tF: -14, sF: -6 }),
      pose({ torso: 168, aN: 128, fN: 132, aF: -20, fF: 20, tN: 18, sN: -2, tF: -14, sF: -6 }),
    ],
  },
  superman: {
    label: 'Superman', duration: 2600, anchor: 'lowest', at: [CX - 15, GROUND], props: [],
    frames: [
      { torso: 90, head: 92, aN: 90, fN: 90, aF: 88, fF: 88, tN: -90, sN: -90, tF: -90, sF: -90, ftN: 0, ftF: 0 },
      { torso: 102, head: 110, aN: 110, fN: 112, aF: 108, fF: 110, tN: -100, sN: -102, tF: -98, sF: -100, ftN: -10, ftF: -10 },
    ],
  },
  uprightRow: {
    label: 'Upright row', view: 'front', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
    frames: [
      { aR: 6, fR: -8, tR: 3, sR: 0 },
      { aR: 96, fR: -52, tR: 3, sR: 0, shrug: 1 },
    ],
  },
  handstandPushup: {
    // Bauch zur Wand, Zehen berühren die Wand; Ellbogen gehen nach hinten
    label: 'Handstand push-up', duration: 2800, anchor: 'handN', at: [168, GROUND - 3], props: ['wall'],
    frames: [
      { torso: -13, head: -8, aN: 0, fN: 0, aF: 2, fF: 2, tN: 166, sN: 166, tF: 165, sF: 165, ftN: 150 },
      { torso: -13, head: -4, aN: -64, fN: 58, aF: -62, fF: 56, tN: 166, sN: 166, tF: 165, sF: 165, ftN: 150 },
    ],
  },
  tibialis: {
    label: 'Tibialis raise', duration: 1600, anchor: 'ground', at: [48, GROUND], props: ['wallLeft'],
    frames: [
      pose({ torso: 192, head: 186, aN: 8, fN: 8, aF: 4, fF: 4, tN: 12, sN: 12, tF: 10, sF: 10, ftN: 90, ftF: 90 }),
      pose({ torso: 192, head: 186, aN: 8, fN: 8, aF: 4, fF: 4, tN: 12, sN: 12, tF: 10, sF: 10, ftN: 135, ftF: 135 }),
    ],
  },
  reverseNordic: {
    label: 'Reverse Nordic', duration: 3200, anchor: 'kneeN', at: [CX + 20, GROUND - 3], props: [],
    frames: [
      { torso: 180, head: 180, aN: 90, fN: 90, aF: 86, fF: 86, tN: 0, sN: -90, tF: -2, sF: -90, ftN: -100, ftF: -100 },
      { torso: 212, head: 206, aN: 120, fN: 120, aF: 116, fF: 116, tN: 32, sN: -90, tF: 30, sF: -90, ftN: -100, ftF: -100 },
    ],
  },
  spanishSquat: {
    label: 'Spanish squat', duration: 3200, anchor: 'ground', at: [CX - 10, GROUND], props: ['bandKnee'],
    frames: [
      pose({ torso: 172, aN: 80, fN: 86, aF: 76, fF: 82, tN: 80, sN: 4, tF: 76, sF: 4 }),
      pose({ torso: 168, aN: 84, fN: 90, aF: 80, fF: 86, tN: 88, sN: 2, tF: 84, sF: 2 }),
    ],
  },
  wallSit: {
    label: 'Wall sit', duration: 3200, anchor: 'ground', at: [60, GROUND], props: ['wallLeft'],
    frames: [
      pose({ torso: 180, head: 180, aN: 40, fN: 84, aF: 36, fF: 80, tN: 90, sN: 0, tF: 88, sF: 0 }),
      pose({ torso: 181, head: 182, aN: 42, fN: 86, aF: 38, fF: 82, tN: 90, sN: 0, tF: 88, sF: 0 }),
    ],
  },
  mountainClimber: {
    label: 'Mountain climbers', duration: 900, anchor: 'handN', at: [CX + 40, GROUND - 3],
    pins: { ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
    frames: (() => {
      // Knie zur Brust, Zwischenstellung knapp über dem Boden, Bein hinten gestreckt
      const base = { torso: 112, head: 115, aN: 2, fN: 2, aF: -2, fF: -2 };
      return [
        { ...base, tN: 82, sN: -55, ftN: -40, tF: -68, sF: -68, ftF: -5 },
        { ...base, tN: 40, sN: -82, ftN: -80, tF: 40, sF: -82, ftF: -80 },
        { ...base, tN: -68, sN: -68, ftN: -5, tF: 82, sF: -55, ftF: -40 },
        { ...base, tN: 40, sN: -82, ftN: -80, tF: 40, sF: -82, ftF: -80 },
      ];
    })(),
  },
  birdDog: {
    label: 'Bird dog', duration: 4000, anchor: 'lowest', at: [CX - 10, GROUND],
    frames: (() => {
      const q = { torso: 109, head: 112, aN: 0, fN: 0, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, ftF: -90 };
      return [q, { ...q, aN: 100, fN: 100, head: 100, tF: -96, sF: -96, ftF: -96 }, q, { ...q, aF: 100, fF: 100, head: 100, tN: -96, sN: -96, ftN: -96 }];
    })(),
  },
  getUp: {
    label: 'Turkish get-up', duration: 7200, anchor: 'lowest', at: [CX, GROUND], props: ['kbHandN'],
    frames: (() => {
      const lie = { torso: -90, head: -90, aN: 180, fN: 180, aF: -110, fF: -110, tN: 145, sN: 35, tF: 90, sF: 90, ftN: 90, ftF: 180 };
      const sit = { torso: -150, head: -160, aN: 180, fN: 180, aF: -35, fF: -35, tN: 140, sN: 30, tF: 90, sF: 90, ftN: 90, ftF: 180 };
      // -180 statt 180: sonst dreht der Rumpf beim Aufrichten fast einmal ganz herum
      const kneel = pose({ torso: -180, head: -180, aN: 180, fN: 180, aF: -4, fF: -4, tN: 90, sN: 0, tF: -20, sF: -90, ftF: -90 });
      const stand = pose({ torso: -180, head: -180, aN: 180, fN: 180, aF: -4, fF: -4 });
      return [lie, sit, kneel, stand, kneel, sit];
    })(),
  },
  burpee: {
    label: 'Burpee', duration: 3200, anchor: 'hip', at: [110, G - 69],
    pins: { handN: holdDuring([150, G - 3], 0.2, 0.6, 0.1), handF: holdDuring([148, G - 3], 0.2, 0.6, 0.1), ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
    frames: (() => {
      const squat = pose({ torso: 122, aN: 20, fN: 20, aF: 16, fF: 16, tN: 112, sN: -20, tF: 110, sF: -20, ftN: 70, at: [96, G - 25] });
      return [
        pose({ at: [110, G - 69] }),
        squat,
        { torso: 110, head: 113, aN: -5, fN: 5, tN: -70, sN: -70, ftN: -5, at: [101, G - 35] },
        squat,
        pose({ aN: 168, fN: 172, aF: 164, fF: 168, ftN: 40, at: [110, G - 84] }),
      ];
    })(),
  },
  externalRotation: {
    // Oberarme bleiben am Körper, die Unterarme drehen von vorn-innen nach außen (Mitte = zeigt zum Betrachter)
    label: 'External rotation', view: 'front', duration: 2800, anchor: 'ground', at: GROUND_AT, props: ['bandHands'],
    frames: [
      { aR: 5, fR: -82, faN: 0.4, tR: 3, sR: 0 },
      { aR: 5, fR: 0, faN: 0.12, tR: 3, sR: 0 },
      { aR: 5, fR: 82, faN: 0.95, tR: 3, sR: 0 },
      { aR: 5, fR: 0, faN: 0.12, tR: 3, sR: 0 },
    ],
  },
  bandWalk: {
    label: 'Banded lateral walk', view: 'front', duration: 2800, anchor: 'ground', at: [CX - 8, GROUND], props: ['miniBand'],
    frames: [
      { aR: 14, fR: 40, tR: 8, sR: -4, tL: 8, sL: -4, thighScale: 0.82, at: [CX - 8, GROUND] },
      { aR: 14, fR: 40, tR: 28, sR: 6, tL: 8, sL: -4, thighScale: 0.82, at: [CX - 2, GROUND] },
      { aR: 14, fR: 40, tR: 8, sR: -4, tL: 8, sL: -4, thighScale: 0.82, at: [CX + 8, GROUND] },
      { aR: 14, fR: 40, tR: 8, sR: -4, tL: 28, sL: 6, thighScale: 0.82, at: [CX + 2, GROUND] },
    ],
  },
  sledPush: {
    label: 'Sled push', duration: 1000, anchor: 'lowest', at: [CX - 30, GROUND], props: ['sled'],
    frames: (() => {
      const a = pose({ torso: 128, head: 120, aN: 95, fN: 95, aF: 91, fF: 91, tN: 62, sN: -12, tF: -38, sF: -62, ftN: 95, ftF: 30 });
      return [a, { ...swapSides(a), aN: 95, fN: 95, aF: 91, fF: 91 }];
    })(),
  },
  footballDrill: {
    label: 'Pass', duration: 1600, anchor: 'ankleF', at: [CX - 14, GROUND - 3], props: ['ballKick'],
    frames: [
      pose({ torso: 172, aN: 50, fN: 70, aF: -30, fF: -10, tF: 6, sF: -2, ftF: 90, tN: -30, sN: -80, ftN: 20 }),
      pose({ torso: 176, aN: 30, fN: 50, aF: -10, fF: 0, tF: 6, sF: -2, ftF: 90, tN: 12, sN: 8, ftN: 90 }),
      pose({ torso: 170, aN: -10, fN: 20, aF: 40, fF: 70, tF: 6, sF: -2, ftF: 90, tN: 55, sN: 50, ftN: 115 }),
    ],
  },
  juggle: {
    label: 'Ball juggling', duration: 1000, anchor: 'ankleF', at: [CX - 6, GROUND - 3], props: ['ballJuggle'],
    frames: [
      pose({ torso: 176, aN: 30, fN: 50, aF: -20, fF: 0, tF: 4, sF: -2, ftF: 90, tN: 22, sN: -8, ftN: 92 }),
      pose({ torso: 174, aN: 36, fN: 56, aF: -16, fF: 4, tF: 4, sF: -2, ftF: 90, tN: 62, sN: -2, ftN: 104 }),
    ],
  },
  hip9090: {
    // Vorderes Schienbein und hinterer Oberschenkel zeigen zur Seite (im Bild verkürzt)
    label: '90/90 hip stretch', duration: 4000, anchor: 'hip', at: [CX - 6, GROUND - 8],
    frames: [
      { torso: 180, head: 180, aN: 40, fN: 60, tN: 92, sN: 40, shN: 0.35, tF: -70, thF: 0.4, sF: -92, ftN: 90, ftF: -90 },
      { torso: 130, head: 126, aN: 60, fN: 66, tN: 92, sN: 40, shN: 0.35, tF: -70, thF: 0.4, sF: -92, ftN: 90, ftF: -90, bend: 2 },
    ],
  },
  couchStretch: {
    label: 'Couch stretch', duration: 4000, anchor: 'kneeF', at: [30, GROUND - 3], props: ['wallLeft'],
    frames: [
      { torso: 180, head: 180, aN: 60, fN: 80, aF: 56, fF: 76, tN: 90, sN: 0, tF: -20, sF: 180, ftN: 90, ftF: 180 },
      { torso: 188, head: 184, aN: 172, fN: 176, aF: 168, fF: 172, tN: 95, sN: -5, tF: -30, sF: 180, ftN: 90, ftF: 180 },
    ],
  },
  hipFlexorStretch: {
    label: 'Hip flexor stretch', duration: 4000, anchor: 'kneeF', at: [CX - 25, GROUND - 3],
    frames: [
      { torso: 180, head: 180, aN: 4, fN: 4, aF: -4, fF: -4, tN: 90, sN: 0, tF: -20, sF: -90, ftN: 90, ftF: -90 },
      { torso: 184, head: 182, aN: 170, fN: 176, aF: 166, fF: 172, tN: 95, sN: -10, tF: -35, sF: -90, ftN: 90, ftF: -90 },
    ],
  },
  hamstringStretch: {
    label: 'Hamstring stretch', duration: 4000, anchor: 'ankleF', at: [CX - 10, GROUND - 3],
    frames: [
      pose({ torso: 178, aN: 4, fN: 4, aF: -4, fF: -4, tN: 25, sN: 25, ftN: 150, tF: 25, sF: -15 }),
      pose({ torso: 112, head: 118, aN: 52, fN: 52, aF: 48, fF: 48, tN: 25, sN: 25, ftN: 150, tF: 25, sF: -15 }),
    ],
  },
  adductorStretch: {
    label: 'Adductor stretch', view: 'front', duration: 4000, anchor: 'ground', at: GROUND_AT,
    frames: [
      { lean: -8, aR: 30, fR: 80, aL: 30, fL: 80, tR: 70, sR: -2, tL: 50, sL: 50 },
      { lean: -10, aR: 32, fR: 82, aL: 32, fL: 82, tR: 78, sR: -6, tL: 54, sL: 54 },
    ],
  },
  ankleMobility: {
    // Knie schiebt über die Zehen zur Wand, die Ferse bleibt am Boden
    label: 'Ankle mobility', duration: 3000, anchor: 'ankleN', at: [W - 46, GROUND - 3], props: ['wall'],
    pins: { handN: [W - 16, G - 74], handF: [W - 16, G - 72] },
    frames: [
      { torso: 178, aN: 70, fN: 100, tN: 86, sN: 4, tF: -16, sF: -90, ftN: 90, ftF: -90 },
      { torso: 174, aN: 60, fN: 100, tN: 91, sN: -30, tF: -34, sF: -90, ftN: 90, ftF: -90 },
    ],
  },
  worldsGreatest: {
    label: "World's greatest stretch", duration: 4400, anchor: 'ankleN', at: [CX + 30, GROUND - 3],
    frames: [
      { torso: 110, head: 114, aN: 2, fN: 2, aF: -2, fF: -2, tN: 85, sN: 10, tF: -67, sF: -67, ftN: 90, ftF: -5 },
      { torso: 110, head: 156, aN: 180, fN: 180, aF: -2, fF: -2, tN: 85, sN: 10, tF: -67, sF: -67, ftN: 90, ftF: -5 },
    ],
  },
  thoracicRotation: {
    label: 'Thoracic rotation', duration: 3600, anchor: 'lowest', at: [CX - 10, GROUND],
    frames: [
      { torso: 109, head: 100, aN: -30, fN: -60, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, ftF: -90 },
      { torso: 109, head: 160, aN: 180, fN: 180, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, ftF: -90 },
    ],
  },
  catCow: {
    label: 'Cat-cow', duration: 3600, anchor: 'lowest', at: [CX - 10, GROUND],
    frames: [
      { torso: 109, head: 136, aN: 0, fN: 0, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, bend: -8 },
      { torso: 109, head: 48, aN: 0, fN: 0, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, bend: 11 },
    ],
  },
  legSwing: {
    label: 'Leg swings', duration: 1600, anchor: 'ankleF', at: [W - 63, GROUND - 3], props: ['wall'],
    pins: { handN: [W - 16, G - 108], handF: [W - 16, G - 106] },
    frames: [
      pose({ aN: 80, fN: 90, tF: 0, sF: 0, ftF: 90, tN: -38, sN: -56, ftN: 40 }),
      pose({ aN: 80, fN: 90, tF: 0, sF: 0, ftF: 90, tN: 38, sN: 32, ftN: 110 }),
    ],
  },
  foamRoll: {
    label: 'Foam rolling', duration: 2600, anchor: 'hip', at: [CX - 14, GROUND - 18], props: ['roller'],
    frames: [
      { torso: 220, head: 205, aN: -10, fN: -10, aF: -14, fF: -14, tN: 90, sN: 90, tF: 88, sF: 88, ftN: 180, ftF: 180, at: [CX - 14, GROUND - 18] },
      { torso: 220, head: 205, aN: -10, fN: -10, aF: -14, fF: -14, tN: 90, sN: 90, tF: 88, sF: 88, ftN: 180, ftF: 180, at: [CX + 12, GROUND - 18] },
    ],
  },
  skiErg: {
    label: 'SkiErg', duration: 1800, anchor: 'ground', at: [CX - 20, GROUND], props: ['cableFrontHigh'],
    frames: [
      pose({ torso: 182, aN: 160, fN: 166, aF: 156, fF: 162 }),
      pose({ torso: 128, head: 122, aN: -12, fN: -6, aF: -16, fF: -10, tN: 40, sN: -20, tF: 36, sF: -20 }),
    ],
  },
  battleRope: {
    label: 'Battle ropes', duration: 700, anchor: 'ground', at: [CX - 30, GROUND], props: ['ropes'],
    frames: [
      pose({ torso: 160, aN: 70, fN: 105, aF: 25, fF: 60, tN: 60, sN: -20, tF: 56, sF: -20 }),
      pose({ torso: 160, aN: 25, fN: 60, aF: 70, fF: 105, tN: 60, sN: -20, tF: 56, sF: -20 }),
    ],
  },
  swim: {
    label: 'Swimming', duration: 2400, anchor: 'hip', at: [CX - 20, GROUND - 70], props: ['water'], snap: true,
    frames: [
      { torso: 90, head: 96, aN: 90, fN: 90, aF: -90, fF: -80, tN: -84, sN: -84, tF: -96, sF: -96, ftN: -90, ftF: -90 },
      { torso: 90, head: 96, aN: 0, fN: 10, aF: -180, fF: -230, tN: -96, sN: -96, tF: -84, sF: -84, ftN: -90, ftF: -90 },
      { torso: 90, head: 120, aN: -90, fN: -80, aF: -270, fF: -270, tN: -84, sN: -84, tF: -96, sF: -96, ftN: -90, ftF: -90 },
      { torso: 90, head: 96, aN: -180, fN: -230, aF: -360, fF: -350, tN: -96, sN: -96, tF: -84, sF: -84, ftN: -90, ftF: -90 },
      { torso: 90, head: 96, aN: -270, fN: -270, aF: -450, fF: -440, tN: -84, sN: -84, tF: -96, sF: -96, ftN: -90, ftF: -90 },
    ],
  },
  asklingExtender: {
    label: 'Askling extender', duration: 3200, anchor: 'hip', at: [CX + 20, GROUND - 8],
    frames: [
      { torso: -90, head: -90, aN: 100, fN: 100, aF: 96, fF: 96, tN: 200, sN: 90, tF: 90, sF: 90, ftN: 90, ftF: 180 },
      { torso: -90, head: -90, aN: 100, fN: 100, aF: 96, fF: 96, tN: 200, sN: 186, tF: 90, sF: 90, ftN: 110, ftF: 180 },
    ],
  },
  asklingDiver: {
    label: 'Askling diver', duration: 3600, anchor: 'ankleN', at: [CX + 10, GROUND - 3],
    frames: [
      pose({ torso: 178, aN: 4, fN: 4, aF: -4, fF: -4, tN: 4, sN: -2, tF: -2, sF: -4 }),
      pose({ torso: 100, head: 104, aN: 100, fN: 100, aF: 96, fF: 96, tN: 14, sN: -8, tF: -80, sF: -80, ftF: -10 }),
    ],
  },
  asklingGlider: {
    label: 'Askling glider', duration: 3600, anchor: 'ankleN', at: [CX + 20, GROUND - 3],
    pins: { ankleF: aboveFloor('F') },
    frames: [
      pose({ torso: 178, aN: 70, fN: 90, aF: 66, fF: 86, tN: 6, sN: -4, tF: -6, sF: -6 }),
      pose({ torso: 166, aN: 74, fN: 92, aF: 70, fF: 88, tN: 45, sN: -15, tF: -35, sF: -35, ftF: 40 }),
    ],
  },
  isoBridge: {
    // Fersen auf der Bank, Hüfte gehalten - kleines Atmen statt Wiederholung
    label: 'Isometric bridge', duration: 3200, anchor: 'shoulder', at: [64, GROUND - 8], props: ['benchHeels'],
    pins: { ankleN: [166, G - 45], ankleF: [166, G - 45] },
    frames: [
      { torso: -60, head: -84, aN: 96, fN: 90, tN: 118, sN: 80, ftN: 170 },
      { torso: -57, head: -84, aN: 96, fN: 90, tN: 118, sN: 80, ftN: 170 },
    ],
  },
  ballCurl: {
    label: 'Swiss ball hamstring curl', duration: 2800, anchor: 'shoulder', at: [60, GROUND - 10], props: ['swissBall'],
    frames: [
      { torso: -75, head: -82, aN: 100, fN: 95, aF: 96, fF: 92, tN: 95, sN: 95, tF: 93, sF: 93, ftN: 160, ftF: 160 },
      { torso: -60, head: -72, aN: 100, fN: 95, aF: 96, fF: 92, tN: 135, sN: 25, tF: 133, sF: 23, ftN: 120, ftF: 120 },
    ],
  },
};

const GYM_MOTIONS: Record<string, Motion> = { ...BASE_MOTIONS, ...extraMotions(BASE_MOTIONS) };
export const MOTIONS: Record<string, Motion> = { ...GYM_MOTIONS, ...bodyweightMotions(GYM_MOTIONS) };

// ---------------------------------------------------------------------------
// Zuordnung Übung -> Bewegung, Technik-Hinweise
// ---------------------------------------------------------------------------

/** Standard-Katalog (IDs aus AppDbContext.SeedExercises). */
export const EXERCISE_MOTION: Record<number, string | null> = {
  1: 'bench', 2: 'legExtension', 3: 'legCurl', 4: 'calfRaise', 5: 'abduction', 6: 'adduction', 7: 'legPress',
  8: 'pushdown', 9: 'barbellCurl', 10: 'wristCurl', 11: 'wristCurl', 12: 'sprint', 13: 'curl', 14: 'cableRow', 15: 'curl',
  16: 'skullCrusher', 17: 'pullup', 18: 'seatedChestPress', 19: 'machineLateralRaise', 20: 'dip', 21: 'seatedCalfRaise', 22: 'barbellCurl',
  23: 'pulldown', 24: 'seatedDip', 25: 'overheadExt', 26: 'row', 27: 'rearDelt', 28: 'pulldown', 29: 'trapBarDeadlift',
  30: 'dbBench', 31: 'row', 32: 'wallThrow', 33: 'bulgarianSplitSquat', 34: 'broadJump', 35: 'squat', 36: 'singleArmRow', 37: 'dbSquat',
  38: 'dbRow', 39: 'bridge', 40: 'dbPress', 41: 'lunge', 42: 'dbDeadlift', 43: 'curl', 44: 'pulldown', 45: 'chestSupportedRow',
  46: 'pushup', 47: 'plank', 48: 'sidePlank', 49: 'rdl', 50: 'nordic', 51: 'boxJump', 52: 'depthJump', 53: 'twist',
  54: 'woodchop', 55: 'legRaise', 56: 'ladder', 57: 'shuttle', 58: 'shuttle', 59: 'inclineBench', 60: 'inclineDbBench',
  61: 'cableCrossover', 62: 'fly', 63: 'deadlift', 64: 'tbarRow', 65: 'pullup', 66: 'straightArm', 67: 'backExtension', 68: 'ohp',
  69: 'lateralRaise', 70: 'frontRaise', 71: 'facePull', 72: 'shrug', 73: 'frontSquat', 74: 'hackSquat', 75: 'hipThrust',
  76: 'walkingLunge', 77: 'preacherCurl', 78: 'bench', 79: 'cableCrunch', 80: 'abWheel', 81: 'crunch', 82: 'jumpRope',
  83: 'rowing', 84: 'cycling',
  85: 'copenhagen', 86: 'balance', 87: 'jog', 88: 'shuttle', 89: 'sprint', 90: 'jump', 91: 'lateralBound', 92: 'skip',
  93: 'jog', 94: 'invertedRow', 95: 'hollow', 96: 'pallof', 97: 'slRdl', 98: 'stepUp', 99: 'kbSwing', 100: 'clean',
  101: 'pushPress', 102: 'reverseLunge', 103: 'lateralLunge', 104: 'deadBug', 105: 'airSquat', 106: 'jog',
  107: 'smithSquat', 108: 'smithBench', 109: 'seatedPress', 110: 'machineRow', 111: 'assistedPullup', 112: 'assistedDip', 113: 'lyingLegCurl', 114: 'kickback', 115: 'hipThrustMachine', 116: 'hackSquat', 117: 'preacherCurl', 118: 'abCrunchMachine',
  119: 'rotaryTorso', 120: 'inclineChestPress', 121: 'cableLateralRaise', 122: 'cableCurl', 123: 'lowToHighFly', 124: 'calfRaiseMachine', 125: 'beltSquat', 126: 'kickback', 127: 'treadmillRun', 128: 'stairClimber', 129: 'elliptical', 130: 'airBike',
  // v7
  131: 'declineBench', 132: 'declineDbBench', 133: 'dumbbellFly', 134: 'inclineDbFly', 135: 'highToLowFly', 136: 'pullover', 137: 'pulloverMachine', 138: 'floorPress', 139: 'declinePushup', 140: 'diamondPushup', 141: 'seatedChestPress', 142: 'inclineChestPress', 143: 'landminePress', 144: 'weightedDip', 145: 'machineRow', 146: 'machinePulldown', 147: 'machinePulldown', 148: 'singleArmPulldown', 149: 'pullup', 150: 'weightedPullup', 151: 'pendlayRow', 152: 'sealRow', 153: 'meadowsRow', 154: 'rackPull', 155: 'sumoDeadlift', 156: 'goodMorning', 157: 'reverseHyper', 158: 'barbellShrug', 159: 'superman', 160: 'dbPress', 161: 'uprightRow', 162: 'reverseFly', 163: 'cableReverseFly', 164: 'cableFrontRaise', 165: 'plateRaise', 166: 'yRaise', 167: 'smithSeatedPress', 168: 'handstandPushup', 169: 'concentrationCurl', 170: 'inclineCurl', 171: 'spiderCurl', 172: 'cableCurl', 173: 'barbellCurl', 174: 'bayesianCurl', 175: 'preacherCurl', 176: 'pushdown', 177: 'overheadCable', 178: 'singleArmPushdown', 179: 'ezSkull', 180: 'tricepsKickback', 181: 'benchDip', 182: 'seatedDip', 183: 'wristRoller', 184: 'gobletSquat', 185: 'boxSquat', 186: 'pauseSquat', 187: 'safetyBarSquat', 188: 'sissySquat', 189: 'singleLegPress', 190: 'legCurl', 191: 'singleLegExtension', 192: 'singleLegHipThrust', 193: 'pullThrough', 194: 'rdl', 195: 'dbRdl', 196: 'legPressCalf', 197: 'tibialis', 198: 'reverseNordic', 199: 'spanishSquat', 200: 'wallSit', 201: 'singleLegCalfRaise', 202: 'cableAbduction', 203: 'smithSplitSquat', 204: 'gluteHamRaise', 205: 'declineSitup', 206: 'bicycleCrunch', 207: 'vUp', 208: 'toesToBar', 209: 'captainChair', 210: 'lyingLegRaise', 211: 'mountainClimber', 212: 'birdDog', 213: 'landmineRotation', 214: 'getUp', 215: 'hangClean', 216: 'jumpSquat', 217: 'trapBarJump', 218: 'ballSlam', 219: 'rotationalThrow', 220: 'hurdleHop', 221: 'pogo', 222: 'kbCleanPress', 223: 'kbSnatch', 224: 'burpee', 225: 'bandPullApart', 226: 'externalRotation', 227: 'bandWalk', 228: 'hillSprint', 229: 'sledPush', 230: 'resistedSprint', 231: 'sprint', 232: 'shuttle', 233: 'sprint', 234: 'jog', 235: 'jog', 236: 'pass', 237: 'pass', 238: 'pass', 239: 'dribble', 240: 'shot', 241: 'juggle', 242: 'hip9090', 243: 'couchStretch', 244: 'worldsGreatest', 245: 'hamstringStretch', 246: 'hipFlexorStretch', 247: 'adductorStretch', 248: 'ankleMobility', 249: 'thoracicRotation', 250: 'catCow', 251: 'legSwing', 252: 'foamRoll', 253: 'inclineWalk', 254: 'skiErg', 255: 'battleRope', 256: 'swim', 257: 'jumpingJack',
  // v8
  258: 'asklingExtender', 259: 'asklingDiver', 260: 'asklingGlider', 261: 'isoBridge', 262: 'ballCurl', 263: 'singleLegBridge', 264: 'assistedNordic',
  // Körpergewicht (figureBodyweight.ts)
  265: 'sitUp', 266: 'kneePushup', 267: 'reverseCrunch', 268: 'flutterKicks', 269: 'heelTaps', 270: 'toeTouchCrunch', 271: 'seatedKneeTuck', 272: 'lSit', 273: 'boatHold', 274: 'dragonFlag', 275: 'highPlank', 276: 'reversePlank', 277: 'shoulderTaps', 278: 'plankUpDown', 279: 'sidePlankDips', 280: 'bearPlank', 281: 'bearCrawl', 282: 'crabWalk', 283: 'inchworm', 284: 'inclinePushup', 285: 'wallPushup', 286: 'pikePushup', 287: 'clapPushup', 288: 'hinduPushup', 289: 'spidermanPushup', 290: 'scapPushup', 291: 'bodyweightTriceps', 292: 'wallHandstand', 293: 'hangingKneeRaise', 294: 'deadHang', 295: 'scapPullup', 296: 'negativePullup', 297: 'muscleUp', 298: 'proneRaise', 299: 'swimmers', 300: 'pistolSquat', 301: 'curtsyLunge', 302: 'jumpingLunge', 303: 'cossackSquat', 304: 'sumoSquat', 305: 'deepSquatHold', 306: 'stepDown', 307: 'donkeyKick', 308: 'fireHydrant', 309: 'clamshell', 310: 'sideLegRaise', 311: 'bridgeMarch', 312: 'elevatedBridge', 313: 'slidingLegCurl', 314: 'tuckJump', 315: 'starJump', 316: 'lateralHops', 317: 'highKnees', 318: 'buttKicks', 319: 'shadowBoxing', 320: 'downwardDog', 321: 'cobra', 322: 'childPose', 323: 'pigeon', 324: 'quadStretch', 325: 'calfStretch', 326: 'butterfly', 327: 'armCircles',
};

/** Erkennung für eigene Übungen über den Namen (Reihenfolge = Priorität). */
const KEYWORDS: [RegExp, string][] = [
  // Körpergewicht
  [/(knee|knie).*(push[- ]?up|liegestütz)|отжиман.*колен/i, 'kneePushup'], [/(incline|elevated).*push[- ]?up|отжиман.*(возвыш|скам|лав)/i, 'inclinePushup'],
  [/wall.*push[- ]?up|wand.*liegestütz|отжиман.*стен/i, 'wallPushup'], [/pike/i, 'pikePushup'], [/clap/i, 'clapPushup'], [/hindu|dive ?bomber/i, 'hinduPushup'],
  [/spider ?man/i, 'spidermanPushup'], [/scap.*push/i, 'scapPushup'], [/scap.*pull/i, 'scapPullup'], [/negative (pull|chin)|негативн.*подтяг/i, 'negativePullup'],
  [/muscle[- ]?up|выход.*(силой|на две)/i, 'muscleUp'], [/dead ?hang|вис на/i, 'deadHang'], [/hang.*knee raise/i, 'hangingKneeRaise'],
  [/reverse crunch|обратн.*скруч/i, 'reverseCrunch'], [/flutter|scissor kick|ножницы/i, 'flutterKicks'], [/heel (tap|touch)/i, 'heelTaps'],
  [/^l[- ]?sit|уголок/i, 'lSit'], [/boat|лодочка/i, 'boatHold'], [/dragon ?flag/i, 'dragonFlag'], [/reverse plank|обратн.*планка/i, 'reversePlank'],
  [/shoulder tap/i, 'shoulderTaps'], [/bear (crawl|walk)|bärengang/i, 'bearCrawl'], [/bear (plank|hold)/i, 'bearPlank'], [/crab/i, 'crabWalk'], [/inch ?worm/i, 'inchworm'],
  [/pistol|пистолет/i, 'pistolSquat'], [/curtsy|реверанс/i, 'curtsyLunge'], [/jump(ing)? lunge/i, 'jumpingLunge'], [/cossack|kosaken|казач/i, 'cossackSquat'],
  [/sumo squat|приседан.*сумо/i, 'sumoSquat'], [/step[- ]?down/i, 'stepDown'], [/donkey kick/i, 'donkeyKick'], [/fire hydrant/i, 'fireHydrant'], [/clam ?shell/i, 'clamshell'],
  [/tuck jump/i, 'tuckJump'], [/star jump/i, 'starJump'], [/high knees|kniehebelauf/i, 'highKnees'], [/butt kick|anfersen|захл[её]ст/i, 'buttKicks'], [/shadow ?box|schattenbox/i, 'shadowBoxing'],
  [/down(ward)?[- ]?dog/i, 'downwardDog'], [/cobra|кобра/i, 'cobra'], [/child'?s pose/i, 'childPose'], [/pigeon/i, 'pigeon'], [/calf stretch/i, 'calfStretch'], [/quad stretch/i, 'quadStretch'],
  // Genaue Varianten zuerst, sonst gewinnt weiter unten die allgemeine Bewegung
  [/side plank|seitstütz|боковая планка/i, 'sidePlank'], [/bicycle.*crunch|fahrrad.?crunch|велосипед.*скруч|скруч.*велосипед/i, 'bicycleCrunch'],
  [/v[- ]?ups?\b|klappmesser|складка/i, 'vUp'], [/toes[- ]to[- ]bar/i, 'toesToBar'], [/captain'?s chair/i, 'captainChair'],
  [/lying leg raise|beinheben.*lieg|подъ[её]м.*ног.*л[её]жа/i, 'lyingLegRaise'], [/jumping jack|hampelmann/i, 'jumpingJack'],
  [/bulgarian|bulgarisch|болгарск/i, 'bulgarianSplitSquat'], [/reverse lunge|ausfallschritt.*rückwärts|обратн.*выпад|выпад.*назад/i, 'reverseLunge'],
  [/front squat|frontkniebeuge|фронтальн.*присед/i, 'frontSquat'], [/hack squat|hackenschmidt|гакк/i, 'hackSquat'], [/box squat/i, 'boxSquat'],
  [/sissy/i, 'sissySquat'], [/jump(ing)? squat|squat jump/i, 'jumpSquat'], [/sumo/i, 'sumoDeadlift'], [/rack pull/i, 'rackPull'],
  [/good morning/i, 'goodMorning'], [/reverse hyper/i, 'reverseHyper'], [/back extension|hyperext|rückenstrecker|гиперэкстенз/i, 'backExtension'],
  [/pull[- ]?through/i, 'pullThrough'], [/pull[- ]?over|überzug|пуловер/i, 'pullover'], [/pendlay/i, 'pendlayRow'],
  [/floor press/i, 'floorPress'], [/decline.*(push[- ]?up|liegestütz)/i, 'declinePushup'], [/diamond|diamant|алмазн/i, 'diamondPushup'],
  [/decline.*(bench|press)|negativbank/i, 'declineBench'], [/concentration|konzentrations|концентрир/i, 'concentrationCurl'], [/spider curl/i, 'spiderCurl'],
  [/preacher|scott.?curl|скамь.*скотта/i, 'preacherCurl'], [/incline.*curl/i, 'inclineCurl'], [/wrist roller/i, 'wristRoller'],
  [/tricep.*kickback|kickback.*tri/i, 'tricepsKickback'], [/bench dip|bank.?dip/i, 'benchDip'], [/glute[- ]ham/i, 'gluteHamRaise'],
  [/seated calf|wadenheben.*sitz/i, 'seatedCalfRaise'], [/slam/i, 'ballSlam'], [/hang clean/i, 'hangClean'], [/depth jump|drop jump/i, 'depthJump'],
  [/pogo/i, 'pogo'], [/hurdle/i, 'hurdleHop'], [/elliptical|crosstrainer/i, 'elliptical'], [/air ?bike|assault bike/i, 'airBike'],
  [/stair|stepper/i, 'stairClimber'], [/dribbl/i, 'dribble'],
  [/hip flexor|hüftbeuger|сгибател/i, 'hipFlexorStretch'], [/couch stretch|sofa/i, 'couchStretch'], [/90 ?\/ ?90/i, 'hip9090'],
  [/world'?s greatest/i, 'worldsGreatest'], [/hamstring stretch|beinbeuger.*dehn|растяжк.*бицепс бедра/i, 'hamstringStretch'],
  [/adductor stretch|adduktoren.*dehn/i, 'adductorStretch'], [/ankle mob|sprunggelenk.*mobil|голеностоп/i, 'ankleMobility'],
  [/thoracic|t-spine|brustwirbel|грудн/i, 'thoracicRotation'], [/cat[- ]?cow|katze|кошка/i, 'catCow'], [/leg swing|beinschwing|мах/i, 'legSwing'],
  [/foam roll|faszienroll|blackroll|ролл/i, 'foamRoll'], [/wall sit|wandsitz|стульчик/i, 'wallSit'], [/spanish squat/i, 'spanishSquat'],
  [/reverse nordic/i, 'reverseNordic'], [/tibialis|toe raise|zehen heben/i, 'tibialis'], [/mountain climber|bergsteiger|скалолаз/i, 'mountainClimber'],
  [/bird ?dog/i, 'birdDog'], [/burpee|берпи/i, 'burpee'], [/get[- ]?up/i, 'getUp'], [/superman|супермен/i, 'superman'],
  [/upright row|aufrechtes rudern/i, 'uprightRow'], [/landmine/i, 'landminePress'], [/handstand/i, 'handstandPushup'],
  [/external rotation|außenrotation/i, 'externalRotation'], [/band walk|monster walk|lateral walk|side walk/i, 'bandWalk'],
  [/sled push|schlitten schieben/i, 'sledPush'], [/ski ?erg/i, 'skiErg'], [/battle rope/i, 'battleRope'], [/swim|schwimm|плаван/i, 'swim'],
  [/juggl|jonglier|набивани|чеканк/i, 'juggle'], [/passing|rondo|small[- ]sided|shooting|finishing|torschuss|удар|пас/i, 'footballDrill'],
  [/wrist|handgelenk/i, 'wristCurl'], [/askling.*extend/i, 'asklingExtender'], [/askling.*diver/i, 'asklingDiver'], [/askling.*glid/i, 'asklingGlider'],
  [/ball.*(ham|leg) curl|swiss ball curl/i, 'ballCurl'], [/iso.*bridge|bridge hold/i, 'isoBridge'],
  [/chest press|brustpresse/i, 'seatedChestPress'], [/shoulder press machine|machine shoulder press/i, 'seatedPress'],
  [/kickback/i, 'kickback'], [/treadmill|laufband/i, 'jog'],
  [/copenhagen|kopenhagen/i, 'copenhagen'], [/single[- ]leg (balance|stance)|einbeinstand|balance/i, 'balance'],
  [/single[- ]leg (rdl|romanian|deadlift)/i, 'slRdl'], [/inverted row|australian/i, 'invertedRow'], [/hollow/i, 'hollow'],
  [/pallof/i, 'pallof'], [/dead ?bug/i, 'deadBug'], [/step[- ]?up/i, 'stepUp'], [/kettlebell swing|kb swing|swing/i, 'kbSwing'],
  [/clean/i, 'clean'], [/push press/i, 'pushPress'], [/lateral lunge|side lunge|cossack/i, 'lateralLunge'],
  [/lateral bound|skater|seitsprung/i, 'lateralBound'], [/a[- ]skip/i, 'skip'], [/bodyweight squat|air squat/i, 'airSquat'],
  [/tempo run|interval run|jog|warm[- ]?up run|einlaufen/i, 'jog'],
  [/nordic/i, 'nordic'], [/hip thrust/i, 'hipThrust'], [/bridge/i, 'bridge'],
  [/skull/i, 'skullCrusher'], [/pushdown|push-down/i, 'pushdown'], [/overhead.*(ext|tricep)|french press/i, 'overheadExt'],
  [/incline/i, 'inclineBench'], [/bench/i, 'bench'], [/fly|crossover|pec deck/i, 'fly'],
  [/push[- ]?up|liegestütz/i, 'pushup'], [/pull[- ]?up|chin[- ]?up|klimmzug/i, 'pullup'], [/pulldown|lat pull/i, 'pulldown'],
  [/face pull/i, 'facePull'], [/straight[- ]arm/i, 'straightArm'], [/seated.*row|cable row/i, 'cableRow'],
  [/dumbbell.*row|one[- ]arm.*row|single[- ]arm.*row/i, 'dbRow'], [/row(?!ing)|rudern/i, 'row'],
  [/rowing|ergometer|ruderger/i, 'rowing'], [/romanian|rdl/i, 'rdl'],
  [/dead ?lift|kreuzheben/i, 'deadlift'], [/goblet/i, 'gobletSquat'], [/leg press|beinpresse/i, 'legPress'],
  [/lunge|split squat|ausfallschritt|step[- ]?up/i, 'lunge'], [/squat|kniebeuge/i, 'squat'],
  [/leg ext|beinstrecker/i, 'legExtension'], [/leg curl|beinbeuger/i, 'legCurl'], [/calf|wade/i, 'calfRaise'],
  [/abduct/i, 'abduction'], [/adduct/i, 'adduction'],
  [/military|overhead press|shoulder press|ohp|schulterdrücken/i, 'ohp'], [/lateral raise|seitheben/i, 'lateralRaise'],
  [/front raise|frontheben/i, 'frontRaise'], [/rear delt|reverse fly/i, 'rearDelt'], [/shrug/i, 'shrug'],
  [/barbell curl|ez.?bar/i, 'barbellCurl'], [/curl/i, 'curl'], [/dip/i, 'dip'],
  [/plank|stütz/i, 'plank'], [/cable crunch/i, 'cableCrunch'], [/sit[- ]?up/i, 'sitUp'], [/crunch/i, 'crunch'],
  [/ab wheel|rollout/i, 'abWheel'], [/leg raise|knee raise|beinheben/i, 'legRaise'],
  [/twist/i, 'twist'], [/woodchop|chop/i, 'woodchop'], [/wall ?ball|med.?ball/i, 'wallBall'],
  [/box jump/i, 'boxJump'], [/broad jump|long jump|weitsprung/i, 'broadJump'], [/jump rope|skipping|seilspring/i, 'jumpRope'],
  [/jump|sprung|plyo/i, 'jump'], [/ladder|leiter/i, 'ladder'], [/shuttle|cone|cod|change of direction|richtungswechsel/i, 'shuttle'],
  [/sprint|run|lauf|jog/i, 'sprint'], [/cycl|bicycle|bike|fahrrad|rad/i, 'cycling'],
];

export { BODYWEIGHT_EXERCISES } from './bodyweight';

/** Technik-Hinweise für Übungen ohne eigene Animation (Fallback, wenn kein Bewegungsmuster passt). */
const EXERCISE_TECHNIQUE_ONLY: Record<number, string> = {
  10: 'wristCurl', 11: 'wristCurl',
  143: 'landminePress', 159: 'superman', 161: 'uprightRow', 168: 'handstandPushup', 183: 'wristCurl', 197: 'tibialis', 198: 'reverseNordic', 199: 'spanishSquat', 200: 'wallSit', 211: 'mountainClimber', 212: 'birdDog', 214: 'getUp', 224: 'burpee', 226: 'externalRotation', 227: 'bandWalk', 229: 'sledPush', 236: 'footballDrill', 237: 'footballDrill', 238: 'footballDrill', 240: 'footballDrill', 241: 'footballDrill', 242: 'stretch', 243: 'stretch', 244: 'mobilityFlow', 245: 'stretch', 246: 'stretch', 247: 'stretch', 248: 'mobilityFlow', 249: 'mobilityFlow', 250: 'mobilityFlow', 251: 'mobilityFlow', 252: 'foamRoll', 254: 'skiErg', 255: 'battleRope', 256: 'swim',
  258: 'asklingExtender', 259: 'asklingDiver', 260: 'asklingGlider', 261: 'isoBridge', 262: 'ballCurl',
};

type ExerciseLike = { id?: number; name?: Exercise['name']; isCustom?: boolean; trackingType?: TrackingType };

export function motionFor(exercise: ExerciseLike | null | undefined): string | null {
  if (!exercise) return null;
  if (exercise.id && !exercise.isCustom && exercise.id in EXERCISE_MOTION) return EXERCISE_MOTION[exercise.id];
  const name = exercise.name ?? '';
  for (const [re, key] of KEYWORDS) if (re.test(name)) return key;
  if (exercise.trackingType === 'DistanceTime') return 'sprint';
  return null;
}

/** Bewegung + Technik-Hinweise für eine Übung (beides kann null sein). */
export function techniqueFor(exercise: ExerciseLike | null | undefined): { motion: string | null; key: string | null; technique: Technique | null } {
  const motion = motionFor(exercise);
  const key = (motion && (MOTIONS[motion]?.technique ?? motion)) ?? (exercise?.id && !exercise.isCustom ? EXERCISE_TECHNIQUE_ONLY[exercise.id] : null) ?? null;
  return { motion, key, technique: key ? TECHNIQUE[key] ?? null : null };
}

/** Technik-Hinweise und Zielmuskulatur pro Bewegungsmuster. */
export const TECHNIQUE: Record<string, Technique> = {
  ...Object.fromEntries(Object.entries(EXTRA_TECHNIQUE).map(([key, x]) => [key, { muscles: x.muscles, cues: x.en }])),
  // v9: eigene Animationen für Dehnung, Mobilität und Ball
  juggle: { muscles: ["Ball skills", "Coordination"], cues: ["Ball dropped from the hands, touch it with the laces", "Ankle locked, small touches to hip height", "Alternate feet, count touches in a row"] },
  hip9090: { muscles: ["Hip mobility", "Glutes", "Hip flexors"], cues: ["Sit tall: front and back knee both bent at 90\u00b0", "Lean the chest over the front shin with a long back", "Hold 30-60 s, then switch sides"] },
  couchStretch: { muscles: ["Hip flexors", "Quads"], cues: ["Back knee close to the wall, shin up the wall", "Squeeze the glute and tuck the pelvis", "Raise the trunk slowly, hold 30-60 s per side"] },
  hipFlexorStretch: { muscles: ["Hip flexors", "Quads"], cues: ["Half-kneeling, front knee over the ankle", "Squeeze the glute of the back leg, pelvis tucked", "Shift the hips forward, arms up, hold 30-60 s"] },
  hamstringStretch: { muscles: ["Hamstrings", "Calves"], cues: ["Front leg straight, heel down, toes up", "Hinge at the hips with a flat back", "Reach towards the toes, hold 30-60 s per side"] },
  adductorStretch: { muscles: ["Adductors", "Hip mobility"], cues: ["Wide stance, toes forward", "Shift the weight into one bent knee, other leg straight", "Hold 30-60 s, breathe calmly, switch sides"] },
  ankleMobility: { muscles: ["Ankle stability", "Calves"], cues: ["Half-kneeling facing a wall, front foot a hand away", "Drive the knee over the toes to the wall", "Heel stays down, 10 slow reps per side"] },
  worldsGreatest: { muscles: ["Hip mobility", "Thoracic spine", "Hamstrings"], cues: ["Long lunge, both hands inside the front foot", "Elbow down to the instep, then rotate the arm to the ceiling", "Eyes follow the hand, 5 reps per side"] },
  thoracicRotation: { muscles: ["Thoracic spine", "Upper back"], cues: ["On hands and knees, hips over the knees", "Thread one arm under, then open it to the ceiling", "Rotate through the upper back, 8-10 reps per side"] },
  catCow: { muscles: ["Thoracic spine", "Lower back", "Core"], cues: ["On hands and knees, hands under the shoulders", "Round the back and tuck the chin (cat)", "Lift the chest and look forward (cow), move slowly with the breath"] },
  legSwing: { muscles: ["Hip mobility", "Hamstrings", "Hip flexors"], cues: ["Hold on to a wall, stand tall on one leg", "Swing the free leg forward and back, relaxed", "Increase the range gradually, 10-15 swings per side"] },
  // v8: Reha Beinbeuger
  asklingExtender: { muscles: ['Hamstrings'], cues: ['Lie on your back, hold the thigh with both hands at 90\u00b0', 'Slowly straighten the knee until you feel a light stretch', 'Stop before pain, bend back slowly'] },
  asklingDiver: { muscles: ['Hamstrings', 'Glutes'], cues: ['Stand on the injured leg, knee slightly bent', 'Tip forward like a dive: arms forward, other leg straight back', 'Hips level, back straight, return slowly'] },
  asklingGlider: { muscles: ['Hamstrings'], cues: ['Injured leg in front with the weight on it, slight knee bend', 'Slide the other leg backwards on a towel', 'Come back with the help of the hands on a support, not with the hamstring'] },
  isoBridge: { muscles: ['Hamstrings', 'Glutes'], cues: ['Lie on your back, heels on a bench, knees slightly bent', 'Push the heels down and lift the hips', 'Hold, breathe calmly, no pain'] },
  ballCurl: { muscles: ['Hamstrings', 'Glutes', 'Core'], cues: ['Heels on the ball, hips lifted', 'Pull the ball in with the heels, hips stay up', 'Roll back out slowly'] },
  // v7: nur Hinweise (keine eigene Animation)
  landminePress: { muscles: ['Shoulders', 'Upper chest', 'Triceps', 'Core'], cues: ['Hold the end of the bar at shoulder height', 'Press up and forward along the arc of the bar', 'Ribs down, do not lean back'] },
  superman: { muscles: ['Lower back', 'Glutes', 'Upper back'], cues: ['Lie face down, arms stretched forward', 'Lift arms, chest and legs a few centimetres', 'Hold 2 s, keep the neck long'] },
  uprightRow: { muscles: ['Side delts', 'Traps'], cues: ['Grip a little wider than shoulder width', 'Lead with the elbows, pull to lower chest height', 'Stop when the elbows reach shoulder height'] },
  handstandPushup: { muscles: ['Shoulders', 'Triceps', 'Core'], cues: ['Kick up against a wall, hands shoulder-width', 'Lower the head to a triangle in front of the hands', 'Press back up, body stays tight'] },
  tibialis: { muscles: ['Shins', 'Ankle stability'], cues: ['Back against a wall, heels about a foot away', 'Pull the toes up as high as possible', 'Lower slowly - great for shin splints and knees'] },
  reverseNordic: { muscles: ['Quads', 'Hip flexors'], cues: ['Kneel upright, feet anchored or free', 'Lean back as a straight line from knees to head', 'Go only as far as you can come back with control'] },
  spanishSquat: { muscles: ['Quads', 'Patellar tendon'], cues: ['Loop a heavy band behind both knees, anchored in front', 'Sit back with vertical shins until thighs are near parallel', 'Hold 30-45 s - tendon-friendly quad loading'] },
  wallSit: { muscles: ['Quads', 'Glutes'], cues: ['Back flat against the wall', 'Slide down until knees are at 90\u00b0', 'Knees over ankles, breathe and hold'] },
  mountainClimber: { muscles: ['Core', 'Hip flexors', 'Conditioning'], cues: ['Strong plank, hands under shoulders', 'Drive the knees towards the chest one after another', 'Hips stay low and still'] },
  birdDog: { muscles: ['Core', 'Lower back', 'Glutes'], cues: ['On all fours, back flat', 'Extend opposite arm and leg slowly', 'Pause 2 s, keep the hips level'] },
  getUp: { muscles: ['Shoulders', 'Core', 'Glutes', 'Full body'], cues: ['Weight locked out over the shoulder, eyes on it', 'Elbow, hand, bridge, kneel, stand - step by step', 'Reverse the steps slowly on the way down'] },
  burpee: { muscles: ['Full body', 'Conditioning'], cues: ['Squat down and place the hands', 'Jump back to a plank, chest to the floor', 'Jump the feet in and explode up'] },
  externalRotation: { muscles: ['Rotator cuff', 'Rear delts'], cues: ['Elbow at 90\u00b0, pinned to your side (towel helps)', 'Rotate the forearm outward against the band', 'Slow return, no shrugging'] },
  bandWalk: { muscles: ['Glute medius', 'Hip abductors'], cues: ['Band above the knees or at the ankles', 'Half squat, step sideways keeping tension', 'Knees stay out, toes forward'] },
  sledPush: { muscles: ['Quads', 'Glutes', 'Calves', 'Conditioning'], cues: ['Arms locked, body at about 45\u00b0', 'Drive with short, powerful steps', 'Push through the balls of the feet'] },
  footballDrill: { muscles: ['Coordination', 'Conditioning', 'Ball skills'], cues: ['Log total minutes of the drill', 'Rate the effort with session RPE afterwards', 'Use the note for format, e.g. \'4v4, 4 \u00d7 4 min\''] },
  stretch: { muscles: ['Hip mobility', 'Hamstrings', 'Hip flexors'], cues: ['Ease into the stretch, no bouncing', 'Hold 30-60 s per side and breathe out slowly', 'Mild tension, never sharp pain'] },
  mobilityFlow: { muscles: ['Hip mobility', 'Thoracic spine', 'Ankle stability'], cues: ['Controlled reps through the full range', '5-10 reps per side, slow and smooth', 'Ideal in the warm-up before training'] },
  foamRoll: { muscles: ['Legs', 'Back'], cues: ['Roll slowly, about 2-3 cm per second', 'Pause 20-30 s on tender spots', 'Skip joints and the lower back'] },
  skiErg: { muscles: ['Lats', 'Core', 'Triceps', 'Conditioning'], cues: ['Arms high, pull down with the lats', 'Hinge at the hips as the hands pass the knees', 'Stand tall again before the next pull'] },
  battleRope: { muscles: ['Shoulders', 'Core', 'Conditioning'], cues: ['Athletic stance, slight squat', 'Fast alternating waves from the shoulders', 'Work 20-30 s, rest, repeat'] },
  swim: { muscles: ['Full body', 'Conditioning'], cues: ['Log total minutes in the water', 'Add distance or stroke in the note', 'Good low-impact recovery session'] },
  wristCurl: { muscles: ['Forearms', 'Grip'], cues: ['Forearms rest on the thighs or a bench', 'Only the wrists move', 'Full range, slow and controlled'] },
  squat: { muscles: ['Quads', 'Glutes', 'Adductors', 'Core'], cues: ['Bar on upper back, feet shoulder-width', 'Brace your core before each rep', 'Knees track over toes, hips to knee height or lower', 'Drive up through the whole foot'] },
  gobletSquat: { muscles: ['Quads', 'Glutes', 'Core'], cues: ['Hold the weight at chest height', 'Sit down between your knees', 'Keep chest up and heels on the floor'] },
  deadlift: { muscles: ['Glutes', 'Hamstrings', 'Lower back', 'Traps'], cues: ['Bar over mid-foot, shins close to the bar', 'Neutral spine - brace, then push the floor away', 'Hips and shoulders rise together', 'Lock out with glutes, do not lean back'] },
  rdl: { muscles: ['Hamstrings', 'Glutes', 'Lower back'], cues: ['Soft knees, push the hips back', 'Weight slides along the thighs', 'Stop when you feel the hamstring stretch', 'Back stays flat'] },
  bench: { muscles: ['Chest', 'Triceps', 'Front delts'], cues: ['Shoulder blades pulled back and down', 'Feet planted, slight arch', 'Lower to mid-chest, elbows ~45°', 'Press up and slightly back'] },
  inclineBench: { muscles: ['Upper chest', 'Front delts', 'Triceps'], cues: ['Bench at 30-45°', 'Lower to upper chest', 'Keep wrists stacked over elbows'] },
  dbBench: { muscles: ['Chest', 'Triceps', 'Front delts'], cues: ['Dumbbells over the chest at the top', 'Lower slowly to chest level', 'Press up and slightly together'] },
  skullCrusher: { muscles: ['Triceps'], cues: ['Upper arms stay still and vertical', 'Lower the weight towards your forehead', 'Extend fully without locking hard'] },
  ohp: { muscles: ['Shoulders', 'Triceps', 'Upper chest', 'Core'], cues: ['Squeeze glutes and brace - no leaning back', 'Bar starts on the front of the shoulders', 'Press straight up, head moves through at the top'] },
  dbPress: { muscles: ['Shoulders', 'Triceps'], cues: ['Start at ear height, palms forward', 'Press up without arching your back', 'Control the way down'] },
  row: { muscles: ['Lats', 'Upper back', 'Rear delts', 'Biceps'], cues: ['Hinge forward, back flat', 'Pull to the lower ribs', 'Squeeze shoulder blades together at the top'] },
  dbRow: { muscles: ['Lats', 'Upper back', 'Biceps'], cues: ['Support yourself, back flat', 'Pull elbow towards the hip', 'Lower until the arm is straight'] },
  pullup: { muscles: ['Lats', 'Biceps', 'Upper back'], cues: ['Start from a dead hang', 'Pull the chest to the bar, elbows down', 'No swinging - control the descent'] },
  pulldown: { muscles: ['Lats', 'Biceps', 'Upper back'], cues: ['Lean back slightly, chest up', 'Pull the bar to the upper chest', 'Let the arms extend fully at the top'] },
  curl: { muscles: ['Biceps', 'Forearms'], cues: ['Elbows stay pinned to your sides', 'Curl up without swinging', 'Lower slowly (2-3 s)'] },
  barbellCurl: { muscles: ['Biceps', 'Forearms'], cues: ['Shoulder-width grip', 'Elbows stay still', 'Full range: straight arm to full squeeze'] },
  pushdown: { muscles: ['Triceps'], cues: ['Elbows fixed at your sides', 'Push down until arms are straight', 'Only the forearms move'] },
  overheadExt: { muscles: ['Triceps (long head)'], cues: ['Elbows point up and stay narrow', 'Lower the weight behind your head', 'Extend fully overhead'] },
  frontRaise: { muscles: ['Front delts'], cues: ['Slight bend in the elbows', 'Raise to shoulder height', 'No momentum from the hips'] },
  lateralRaise: { muscles: ['Side delts'], cues: ['Lead with the elbows', 'Raise to shoulder height, not higher', 'Lower slowly'] },
  rearDelt: { muscles: ['Rear delts', 'Upper back'], cues: ['Hinge forward or use the machine pad', 'Open the arms wide, slight elbow bend', 'Squeeze the back of the shoulders'] },
  shrug: { muscles: ['Traps'], cues: ['Arms stay straight', 'Lift shoulders straight up to the ears', 'Pause at the top'] },
  facePull: { muscles: ['Rear delts', 'Upper back', 'Rotator cuff'], cues: ['Rope at face height', 'Pull towards the forehead, elbows high', 'Rotate hands back at the end'] },
  straightArm: { muscles: ['Lats', 'Core'], cues: ['Arms almost straight', 'Pull the bar down to the thighs', 'Keep the torso still'] },
  cableRow: { muscles: ['Mid back', 'Lats', 'Biceps'], cues: ['Sit tall, knees slightly bent', 'Pull the handle to the belly', 'Do not rock the torso'] },
  lunge: { muscles: ['Quads', 'Glutes', 'Hamstrings'], cues: ['Long stride, torso upright', 'Back knee almost touches the floor', 'Push through the front heel'] },
  calfRaise: { muscles: ['Calves'], cues: ['Full stretch at the bottom', 'Rise onto the balls of the feet', 'Pause 1 s at the top'] },
  hipThrust: { muscles: ['Glutes', 'Hamstrings'], cues: ['Upper back on the bench', 'Drive hips up until body is straight', 'Chin tucked, squeeze glutes at the top'] },
  bridge: { muscles: ['Glutes', 'Hamstrings', 'Core'], cues: ['Feet flat, close to the glutes', 'Push hips up through the heels', 'Do not overarch the lower back'] },
  plank: { muscles: ['Core', 'Shoulders'], cues: ['Elbows under the shoulders', 'Straight line from head to heels', 'Squeeze glutes and breathe'] },
  pushup: { muscles: ['Chest', 'Triceps', 'Shoulders', 'Core'], cues: ['Hands slightly wider than shoulders', 'Body stays one straight line', 'Chest to the floor, elbows ~45°'] },
  crunch: { muscles: ['Abs'], cues: ['Lower back stays on the floor', 'Curl the ribs towards the pelvis', 'Do not pull on the neck'] },
  cableCrunch: { muscles: ['Abs'], cues: ['Kneel, rope next to the head', 'Round the spine down towards the knees', 'Hips stay still'] },
  abWheel: { muscles: ['Abs', 'Lats', 'Shoulders'], cues: ['Start on the knees, arms straight', 'Roll out as far as you can control', 'Keep the lower back from sagging'] },
  legRaise: { muscles: ['Lower abs', 'Hip flexors'], cues: ['Hang still, no swinging', 'Raise legs to hip height or higher', 'Lower slowly'] },
  dip: { muscles: ['Chest', 'Triceps', 'Front delts'], cues: ['Shoulders down, chest up', 'Lower until upper arms are parallel to the floor', 'Press up to straight arms'] },
  nordic: { muscles: ['Hamstrings'], cues: ['Heels locked, hips straight', 'Fall forward as slowly as possible', 'Catch yourself with the hands, push back up'] },
  sprint: { muscles: ['Hamstrings', 'Glutes', 'Calves', 'Hip flexors'], cues: ['Lean forward during acceleration', 'Drive knees up, punch arms', 'Land on the balls of the feet', 'Full rest between sprints'] },
  shuttle: { muscles: ['Legs', 'Glutes', 'Core'], cues: ['Lower the hips before the turn', 'Plant the outside foot, push off hard', 'Eyes up, short quick steps'] },
  ladder: { muscles: ['Calves', 'Hip flexors', 'Coordination'], cues: ['Stay on the balls of the feet', 'Quick, light contacts', 'Arms move with the legs'] },
  jumpRope: { muscles: ['Calves', 'Shoulders', 'Conditioning'], cues: ['Small jumps, 2-3 cm off the floor', 'Turn the rope with the wrists', 'Stay relaxed and rhythmic'] },
  rowing: { muscles: ['Legs', 'Back', 'Arms', 'Conditioning'], cues: ['Order: legs - body - arms', 'Return: arms - body - legs', 'Power comes from the legs'] },
  cycling: { muscles: ['Quads', 'Glutes', 'Conditioning'], cues: ['Saddle height: slight knee bend at the bottom', 'Smooth, round pedal strokes', 'Keep the upper body relaxed'] },
  jump: { muscles: ['Glutes', 'Quads', 'Calves'], cues: ['Quick dip, swing the arms', 'Explode up through the hips', 'Land soft with bent knees'] },
  boxJump: { muscles: ['Glutes', 'Quads', 'Calves'], cues: ['Swing arms and jump up onto the box', 'Land soft in a half squat', 'Step down - do not jump down'] },
  broadJump: { muscles: ['Glutes', 'Hamstrings', 'Quads'], cues: ['Load the hips, swing arms back', 'Jump forward and up', 'Stick the landing, knees over toes'] },
  wallBall: { muscles: ['Legs', 'Shoulders', 'Core'], cues: ['Ball at chest, squat down', 'Use the leg drive to throw', 'Catch and go straight into the next squat'] },
  legExtension: { muscles: ['Quads'], cues: ['Pad on the lower shin', 'Extend until legs are straight', 'Lower slowly, do not let the weight drop'] },
  legCurl: { muscles: ['Hamstrings'], cues: ['Knees in line with the machine axis', 'Curl the heels under the seat', 'Control the way back'] },
  legPress: { muscles: ['Quads', 'Glutes'], cues: ['Feet shoulder-width on the platform', 'Lower until knees are ~90°', 'Do not lock the knees at the top'] },
  fly: { muscles: ['Chest', 'Front delts'], cues: ['Slight bend in the elbows, keep it fixed', 'Open until you feel a chest stretch', 'Bring hands together in front of the chest'] },
  abduction: { muscles: ['Glute medius', 'Hip abductors'], cues: ['Sit tall, back against the pad', 'Push the knees outwards', 'Return slowly'] },
  adduction: { muscles: ['Adductors'], cues: ['Sit tall, back against the pad', 'Squeeze the knees together', 'Control the opening'] },
  twist: { muscles: ['Obliques', 'Abs'], cues: ['Lean back slightly, chest up', 'Rotate the shoulders, not only the arms', 'Feet on the floor for beginners'] },
  woodchop: { muscles: ['Obliques', 'Core', 'Shoulders'], cues: ['Arms almost straight', 'Rotate through the torso diagonally', 'Pivot on the back foot'] },
  seatedPress: { muscles: ['Shoulders', 'Triceps'], cues: ['Handles at shoulder height, back against the pad', 'Press up without locking the elbows hard', 'Lower slowly to shoulder height'] },
  seatedChestPress: { muscles: ['Chest', 'Triceps', 'Front delts'], cues: ['Seat so the handles are at mid-chest', 'Shoulder blades back against the pad', 'Press forward, return slowly until you feel a chest stretch'] },
  kickback: { muscles: ['Glutes', 'Hamstrings'], cues: ['Hips stay square, slight lean forward', 'Push the heel back and up with the glute', 'No arching of the lower back - control the return'] },
  copenhagen: { muscles: ['Adductors', 'Core', 'Obliques'], cues: ['Forearm under the shoulder, top foot or knee on the bench', 'Lift the hips until the body is straight', 'Bring the bottom leg up to the bench', 'Lower slowly - stop if groin pain goes above 3/10'] },
  balance: { muscles: ['Ankle stability', 'Glute medius', 'Core'], cues: ['Standing knee slightly bent, hip level', 'Weight over the middle of the foot', 'Look ahead, keep the trunk still'] },
  jog: { muscles: ['Calves', 'Quads', 'Conditioning'], cues: ['Relaxed shoulders, arms swing forward and back', 'Short, quick steps under the body', 'Breathe steadily - pace by heart rate or talk test'] },
  skip: { muscles: ['Hip flexors', 'Calves', 'Coordination'], cues: ['Drive the knee to hip height', 'Push the foot down under the hip', 'Arms opposite to the legs, stay tall'] },
  lateralBound: { muscles: ['Glutes', 'Glute medius', 'Quads'], cues: ['Push off sideways from the outside leg', 'Land on one leg, knee over the toes', 'Hold the landing for a second before the next bound'] },
  airSquat: { muscles: ['Quads', 'Glutes', 'Core'], cues: ['Feet shoulder-width, toes slightly out', 'Sit down and back, chest up', 'Knees follow the toes, heels down'] },
  invertedRow: { muscles: ['Upper back', 'Lats', 'Biceps', 'Core'], cues: ['Body straight from heels to head', 'Pull the chest to the bar', 'Squeeze the shoulder blades, lower slowly'] },
  hollow: { muscles: ['Abs', 'Core'], cues: ['Press the lower back into the floor', 'Arms and legs long and low', 'Hold the banana shape and breathe'] },
  pallof: { muscles: ['Core', 'Obliques'], cues: ['Stand side-on to the cable or band', 'Press the hands straight forward from the chest', 'Do not let the trunk rotate - hold 1-2 s'] },
  slRdl: { muscles: ['Hamstrings', 'Glutes', 'Glute medius'], cues: ['Standing knee soft, hips square', 'Hinge forward, free leg goes back in one line', 'Stop at a hamstring stretch, drive the hip forward'] },
  stepUp: { muscles: ['Quads', 'Glutes'], cues: ['Whole foot on the box', 'Push up through the front leg - no jump from the back foot', 'Control the way down'] },
  kbSwing: { muscles: ['Glutes', 'Hamstrings', 'Lower back', 'Core'], cues: ['Hinge, do not squat - hips go back', 'Snap the hips forward, arms just guide the bell', 'Bell floats to chest height, glutes tight at the top'] },
  clean: { muscles: ['Glutes', 'Quads', 'Traps', 'Explosive power'], cues: ['Start like a deadlift, bar close to the shins', 'Jump explosively: hips, knees and ankles extend', 'Pull under and catch the bar on the shoulders, elbows high'] },
  pushPress: { muscles: ['Shoulders', 'Triceps', 'Quads'], cues: ['Short dip of the knees, trunk upright', 'Drive up with the legs and press at the same time', 'Lock out overhead, bar over the mid-foot'] },
  lateralLunge: { muscles: ['Adductors', 'Glutes', 'Quads'], cues: ['Big step to the side, toes forward', 'Sit back into the bent leg, other leg straight', 'Push back to the start through the heel'] },
  deadBug: { muscles: ['Abs', 'Core'], cues: ['Lower back stays on the floor', 'Lower opposite arm and leg slowly', 'Breathe out as you extend'] },
};

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const FIELDS = POSE_FIELDS;

function interpolatePose(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Pose;
  for (const f of FIELDS) {
    if (a[f] === undefined || b[f] === undefined) continue;
    out[f] = lerp(a[f], b[f], t);
  }
  return out;
}

/** Pose + Ankerziel zum Zeitpunkt `phase` (0..1) einer Bewegung. */
export function sampleMotion(motion: Motion, phase: number): { pose: Pose; at: Pt } {
  const frames = motion.frames;
  const n = frames.length;
  const segments = motion.snap ? n - 1 : n;
  const pos = (((phase % 1) + 1) % 1) * (motion.snap ? n : n);
  let i = Math.floor(pos);
  let t = pos - i;
  if (motion.snap && i >= segments) {
    // Haltephase am Ende, dann Sprung zurück zum ersten Frame
    i = n - 1;
    t = 0;
  }
  const front = motion.view === 'front';
  const a = resolvePose(frames[i % n], front);
  const b = resolvePose(frames[(i + 1) % n], front);
  const e = ease(t);
  const at0 = frames[i % n].at ?? motion.at;
  const at1 = frames[(i + 1) % n].at ?? motion.at;
  return { pose: interpolatePose(a, b, e), at: [lerp(at0[0], at1[0], e), lerp(at0[1], at1[1], e)] };
}

export function buildSkeleton(motion: Motion, phase: number): Skeleton {
  const { pose: p, at } = sampleMotion(motion, phase);
  const raw = motion.view === 'front' ? frontSkeleton(p) : sideSkeleton(p);
  return applyPins(anchorSkeleton(raw, motion.anchor ?? 'ground', at), motion, phase);
}

/** Rumpf: gerade Linie oder gekrümmt (Katze-Kuh, Crunch). Rücken = links von der Richtung Hüfte -> Schulter. */
function torsoPath(hip: Pt, shoulder: Pt, bend: number): string {
  if (Math.abs(bend) < 0.3) return line(hip, shoulder, 'fx-torso');
  const m = mid(hip, shoulder);
  const len = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1]) || 1;
  const c: Pt = [m[0] + ((shoulder[1] - hip[1]) / len) * bend * 2, m[1] - ((shoulder[0] - hip[0]) / len) * bend * 2];
  return `<path class="fx-torso" fill="none" d="M ${f1(hip[0])} ${f1(hip[1])} Q ${f1(c[0])} ${f1(c[1])} ${f1(shoulder[0])} ${f1(shoulder[1])}"/>`;
}

function renderProp(name: string, s: Skeleton, phase: number): string {
  const hm = mid(s.handN, s.handF);
  switch (name) {
    case 'barbell': return circle(hm, 10, 'fx-plate') + circle(hm, 3, 'fx-hub');
    case 'barbellBack': { const p = add(s.shoulder, [-3, 2]); return circle(p, 10, 'fx-plate') + circle(p, 3, 'fx-hub'); }
    case 'barbellHip': return circle(add(s.hip, [0, -10]), 10, 'fx-plate') + circle(add(s.hip, [0, -10]), 3, 'fx-hub');
    case 'dumbbells': return [s.handN, s.handF].map((h) => rect(h[0] - 6, h[1] - 3.5, 12, 7, 'fx-db', 2)).join('');
    case 'dumbbellOne': return rect(hm[0] - 7, hm[1] - 4, 14, 8, 'fx-db', 2);
    case 'dumbbellChest': return rect(hm[0] - 6, hm[1] - 6, 12, 12, 'fx-db', 3);
    case 'kettlebell': return circle(add(hm, [0, 8]), 7, 'fx-db') + `<path class="fx-cable" fill="none" d="M ${f1(hm[0] - 5)} ${f1(hm[1] + 4)} Q ${f1(hm[0])} ${f1(hm[1] - 4)} ${f1(hm[0] + 5)} ${f1(hm[1] + 4)}"/>`;
    case 'ball': return circle(add(hm, [0, -4]), 8, 'fx-ball');
    case 'ballFront': return circle(hm, 7, 'fx-ball');
    case 'wheel': return circle(add(hm, [0, 4]), 7, 'fx-plate') + circle(add(hm, [0, 4]), 2, 'fx-hub');
    case 'bench': return rect(48, G - 36, 96, 8, 'fx-gear') + rect(60, G - 28, 6, 28, 'fx-gear', 1) + rect(126, G - 28, 6, 28, 'fx-gear', 1);
    case 'benchIncline': return `<polygon class="fx-gear" points="56,${G - 62} 70,${G - 68} 140,${G - 38} 140,${G - 30}"/>` + rect(122, G - 34, 6, 34, 'fx-gear', 1) + rect(66, G - 62, 6, 62, 'fx-gear', 1);
    case 'benchLow': return rect(40, G - 42, 44, 8, 'fx-gear') + rect(52, G - 34, 6, 34, 'fx-gear', 1);
    case 'seat': case 'machineSeat': return rect(s.hip[0] - 18, s.hip[1] + 4, 40, 7, 'fx-gear') + rect(s.hip[0] - 2, s.hip[1] + 11, 6, GROUND - s.hip[1] - 11, 'fx-gear', 1)
      + (name === 'machineSeat' ? rect(s.hip[0] - 26, s.hip[1] - 50, 7, 54, 'fx-gear') : '');
    case 'floorSeat': return rect(s.hip[0] - 16, s.hip[1] + 4, 34, GROUND - s.hip[1] - 4, 'fx-gear');
    case 'pressSeat': return `<polygon class="fx-gear" points="30,${G - 54} 50,${G - 8} 104,${G - 18} 96,${G - 30}"/>` + rect(40, G - 8, 70, 8, 'fx-gear', 1);
    case 'platform': { const a = mid(s.ankleN, s.toeN); return `<line class="fx-cable-thick" x1="${f1(a[0] - 12)}" y1="${f1(a[1] + 14)}" x2="${f1(a[0] + 10)}" y2="${f1(a[1] - 16)}"/>`; }
    case 'frontSeat': return rect(s.hip[0] - 26, s.hip[1] + 4, 52, 7, 'fx-gear') + rect(s.hip[0] - 3, s.hip[1] + 11, 6, GROUND - s.hip[1] - 11, 'fx-gear', 1)
      + rect(s.hip[0] - 20, s.hip[1] - 52, 40, 54, 'fx-gear-soft');
    case 'pullBar': { const y = Math.min(s.handN[1], s.handF[1]) - 1; return line([CX - 50, y], [CX + 50, y], 'fx-bar'); }
    case 'dipBars': return line([s.handN[0] - 26, s.handN[1] + 1], [s.handN[0] + 26, s.handN[1] + 1], 'fx-bar') + line([s.handN[0] + 20, s.handN[1] + 1], [s.handN[0] + 20, GROUND], 'fx-gear-line');
    case 'cableTopN': return line([s.hip[0] + 6, 6], s.handN, 'fx-cable') + circle([s.hip[0] + 6, 6], 4, 'fx-hub');
    case 'cableTop': return line([s.hip[0] + 6, 6], hm, 'fx-cable') + circle([s.hip[0] + 6, 6], 4, 'fx-hub');
    case 'cableHigh': { const px = s.shoulder[0] + 16; return line([px, 10], s.handN, 'fx-cable') + circle([px, 10], 4, 'fx-hub'); }
    case 'cableFront': return line([W - 12, s.shoulder[1] - 4], hm, 'fx-cable') + rect(W - 16, 10, 8, GROUND - 10, 'fx-gear', 1);
    case 'cableFrontHigh': return line([W - 12, 22], hm, 'fx-cable') + rect(W - 16, 10, 8, GROUND - 10, 'fx-gear', 1);
    case 'cableFrontLow': return line([W - 12, s.hip[1] - 14], hm, 'fx-cable') + rect(W - 16, 60, 8, GROUND - 60, 'fx-gear', 1);
    case 'cableChop': return line([CX - 70, 14], s.handN, 'fx-cable') + circle([CX - 70, 14], 4, 'fx-hub');
    case 'calfStep': return rect(CX - 2, GROUND - 12, 46, 12, 'fx-gear', 2);
    case 'box': return rect(128, GROUND - 36, 56, 36, 'fx-gear', 2);
    case 'wall': return rect(W - 14, 0, 8, GROUND, 'fx-gear', 0);
    case 'anchorPad': return rect(s.ankleN[0] - 12, s.ankleN[1] - 12, 18, 9, 'fx-gear');
    case 'rower': return rect(30, GROUND - 6, 160, 6, 'fx-gear', 2) + rect(s.hip[0] - 12, s.hip[1] + 4, 26, 6, 'fx-gear') + rect(W - 44, GROUND - 40, 10, 34, 'fx-gear') + line([W - 40, GROUND - 34], hm, 'fx-cable');
    case 'bike': {
      const crank: Pt = [s.hip[0] + 22, s.hip[1] + 45];
      const bar: Pt = [s.hip[0] + 56, s.hip[1] - 20];
      return rect(s.hip[0] - 12, s.hip[1] + 3, 26, 6, 'fx-gear')
        + line([s.hip[0], s.hip[1] + 9], [crank[0], crank[1]], 'fx-gear-line')
        + line([crank[0], crank[1]], bar, 'fx-gear-line') + line(bar, [bar[0] + 8, bar[1] - 2], 'fx-gear-line')
        + circle(crank, 12, 'fx-wheel') + line(crank, [crank[0], GROUND], 'fx-gear-line') + line([crank[0] - 30, GROUND], [crank[0] + 40, GROUND], 'fx-gear-line');
    }
    case 'cones': return [40, 180].map((x) => `<polygon class="fx-cone" points="${x - 6},${GROUND} ${x + 6},${GROUND} ${x},${GROUND - 14}"/>`).join('');
    case 'ladder': return line([20, GROUND - 1], [200, GROUND - 1], 'fx-gear-line') + [30, 60, 90, 120, 150, 180].map((x) => line([x, GROUND - 4], [x + 10, GROUND + 2], 'fx-gear-line')).join('');
    case 'rope': {
      // Das Seil kreist in der Seitenansicht um den Körper (über den Kopf, unter den Füßen durch).
      const a = phase * Math.PI * 2;
      const c: Pt = [s.hip[0] + 2, (s.head[1] + GROUND) / 2];
      const ry = (GROUND - s.head[1]) / 2 + 10;
      const P: Pt = [c[0] + Math.sin(a) * 30, c[1] - Math.cos(a) * ry];
      const curve = (h: Pt, bend: number) => {
        const m = mid(h, P);
        const dx = P[0] - h[0];
        const dy = P[1] - h[1];
        const len = Math.hypot(dx, dy) || 1;
        const C: Pt = [m[0] - (dy / len) * bend, m[1] + (dx / len) * bend];
        return `M ${f1(h[0])} ${f1(h[1])} Q ${f1(C[0])} ${f1(C[1])} ${f1(P[0])} ${f1(P[1])}`;
      };
      return `<path class="fx-cable" fill="none" d="${curve(s.handN, 14)} ${curve(s.handF, -14)}"/>`;
    }
    // v9
    case 'wallLeft': return rect(6, 0, 8, GROUND, 'fx-gear', 0);
    case 'landmine': return line(s.handN, [W - 18, GROUND - 2], 'fx-bar') + circle([W - 18, GROUND - 4], 4, 'fx-hub') + circle(s.handN, 3.5, 'fx-hub');
    case 'bandKnee': { const k = s.kneeN; return line(k, [W - 14, k[1] - 2], 'fx-cable-thick') + rect(W - 18, k[1] - 26, 8, GROUND - k[1] + 26, 'fx-gear', 1); }
    case 'bandHands': return line(s.handN, s.handF, 'fx-cable-thick');
    case 'miniBand': return line(s.kneeN, s.kneeF, 'fx-cable-thick');
    case 'sled': { const x = Math.max(s.handN[0], s.handF[0]) + 1; const y = Math.min(s.handN[1], s.handF[1]) - 4;
      return rect(x, y, 6, GROUND - y, 'fx-gear', 1) + rect(x - 2, GROUND - 16, 30, 14, 'fx-gear', 2) + rect(x + 6, GROUND - 30, 14, 14, 'fx-plate', 2); }
    case 'ballKick': return circle([CX + 18, GROUND - 7], 7, 'fx-ball');
    case 'ballJuggle': { const h = 8 + 30 * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)); return circle([s.toeN[0] + 2, s.toeN[1] - h], 7, 'fx-ball'); }
    case 'kbHandN': { const h = s.handN; return circle(add(h, [0, -6]), 6, 'fx-db'); }
    case 'roller': return circle([CX + 20, GROUND - 7], 7, 'fx-plate');
    case 'swissBall': return circle([s.ankleN[0] + 2, GROUND - 12], 12, 'fx-ball');
    case 'water': return `<path class="fx-cable" fill="none" d="M 8 ${GROUND - 78} q 13 -5 26 0 t 26 0 t 26 0 t 26 0 t 26 0 t 26 0 t 26 0 t 26 0"/>`;
    case 'ropes': {
      const end: Pt = [W - 12, GROUND - 6];
      const wave = (h: Pt, off: number) => {
        const m1: Pt = [h[0] + (end[0] - h[0]) / 3, h[1] + (end[1] - h[1]) / 3 + Math.sin(2 * Math.PI * (phase + off)) * 12];
        const m2: Pt = [h[0] + (2 * (end[0] - h[0])) / 3, h[1] + (2 * (end[1] - h[1])) / 3 - Math.sin(2 * Math.PI * (phase + off)) * 10];
        return `M ${f1(h[0])} ${f1(h[1])} C ${f1(m1[0])} ${f1(m1[1])} ${f1(m2[0])} ${f1(m2[1])} ${f1(end[0])} ${f1(end[1])}`;
      };
      return `<path class="fx-cable-thick" fill="none" d="${wave(s.handN, 0)} ${wave(s.handF, 0.5)}"/>` + rect(end[0] - 4, end[1] - 6, 8, 12, 'fx-gear', 1);
    }
    case 'rackBar': return line([s.handN[0], s.handN[1]], [s.handN[0], GROUND], 'fx-gear-line') + circle(s.handN, 4, 'fx-hub');
    case 'benchHeels': return rect(146, G - 42, 52, 8, 'fx-gear') + rect(156, G - 34, 6, 34, 'fx-gear', 1) + rect(182, G - 34, 6, 34, 'fx-gear', 1);
    default: return renderExtraProp(name, s, phase);
  }
}

const BACK_PROPS = new Set(['bench', 'benchIncline', 'benchLow', 'seat', 'machineSeat', 'floorSeat', 'pressSeat', 'frontSeat',
  'pullBar', 'dipBars', 'box', 'calfStep', 'wall', 'anchorPad', 'rower', 'bike', 'cones', 'ladder', 'cableTop', 'cableTopN', 'cableHigh', 'cableFront',
  'cableFrontHigh', 'cableFrontLow', 'rackBar', 'benchHeels', ...EXTRA_BACK_PROPS, 'cableChop', 'platform', 'wallLeft', 'landmine', 'bandKnee', 'sled', 'roller', 'swissBall', 'water', 'ropes']);

/** Komplettes SVG der Bewegung zum Zeitpunkt `phase` (0..1). */
export function renderFigureSvg(key: string | null | undefined, phase = 0, { title = '' } = {}): string {
  const motion = key ? MOTIONS[key] : undefined;
  if (!motion) return '';
  const s = buildSkeleton(motion, phase);
  const props = motion.props ?? [];
  const back = props.filter((p) => BACK_PROPS.has(p)).map((p) => renderProp(p, s, phase)).join('');
  const front = props.filter((p) => !BACK_PROPS.has(p)).map((p) => renderProp(p, s, phase)).join('');
  const shadowX = motion.view === 'front' ? s.hip[0] : mid(s.ankleN, s.ankleF)[0];
  const airborne = Math.max(0, GROUND - 3 - Math.max(s.ankleN[1], s.ankleF[1], s.toeN[1], s.toeF[1]));
  const shadowW = Math.max(10, 26 - airborne * 0.3);

  let body: string;
  if (motion.view === 'front') {
    body = [
      line(s.hipL, s.kneeF, 'fx-limb'), line(s.kneeF, s.ankleF, 'fx-limb'), line(s.ankleF, s.toeF, 'fx-limb'),
      line(s.shL, s.elbowF, 'fx-limb'), line(s.elbowF, s.handF, 'fx-limb'),
      line(s.hipL, s.hipR, 'fx-limb'), line(s.shL, s.shR, 'fx-limb'), line(s.hip, s.shoulder, 'fx-torso'),
      line(s.hipR, s.kneeN, 'fx-limb'), line(s.kneeN, s.ankleN, 'fx-limb'), line(s.ankleN, s.toeN, 'fx-limb'),
      line(s.shR, s.elbowN, 'fx-limb'), line(s.elbowN, s.handN, 'fx-limb'),
      line(s.shoulder, s.neck, 'fx-limb'), circle(s.head, L.head, 'fx-head'),
    ].join('');
  } else {
    body = [
      // ferne Seite (gedimmt)
      line(s.hip, s.kneeF, 'fx-limb fx-far'), line(s.kneeF, s.ankleF, 'fx-limb fx-far'), line(s.ankleF, s.toeF, 'fx-limb fx-far'),
      line(s.shoulder, s.elbowF, 'fx-limb fx-far'), line(s.elbowF, s.handF, 'fx-limb fx-far'),
      // Rumpf + Kopf
      torsoPath(s.hip, s.shoulder, sampleMotion(motion, phase).pose.bend ?? 0), line(s.shoulder, s.neck, 'fx-limb'), circle(s.head, L.head, 'fx-head'),
      // nahe Seite
      line(s.hip, s.kneeN, 'fx-limb'), line(s.kneeN, s.ankleN, 'fx-limb'), line(s.ankleN, s.toeN, 'fx-limb'),
      line(s.shoulder, s.elbowN, 'fx-limb'), line(s.elbowN, s.handN, 'fx-limb'),
      circle(s.kneeN, 2.2, 'fx-joint'), circle(s.elbowN, 2.2, 'fx-joint'), circle(s.hip, 2.6, 'fx-joint'),
    ].join('');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${VIEW.H}" class="fx-svg" role="img" aria-label="${title || motion.label}">`
    + `<line class="fx-ground" x1="8" y1="${GROUND}" x2="${W - 8}" y2="${GROUND}"/>`
    + `<ellipse class="fx-shadow" cx="${f1(shadowX)}" cy="${GROUND + 2}" rx="${f1(shadowW)}" ry="3"/>`
    + back + body + front + '</svg>';
}
