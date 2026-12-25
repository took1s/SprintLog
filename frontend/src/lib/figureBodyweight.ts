// Übungen mit dem eigenen Körpergewicht (IDs 265-327): eigene Bewegungen.
// Die Technik-Hinweise dazu stehen in figureBodyweightTechnique.ts.

import { aboveFloor, add, CX, GROUND, GROUND_AT, pose, swapSides } from './figurePose';
import type { Motion, Pin, Pose } from './figurePose';

const G = GROUND;
const headHand: Pin = (s) => add(s.head, [2, -7]);
const variant = (m: Motion, over: Partial<Motion>): Motion => ({ ...m, ...over });
/** Hand auf einem Kreis um die Schulter. */
const circleHand = (offset: number): Pin => (s, phase) => {
  const a = 2 * Math.PI * phase + offset;
  return add(s.shoulder, [48.9 * Math.sin(a), 48.9 * Math.cos(a)]);
};
/** Hand darf nicht durch den Boden gehen. */
const handAbove = (side: 'N' | 'F'): Pin => (s) => [s[`hand${side}`][0], Math.min(s[`hand${side}`][1], G - 3)];
const HANDS_ABOVE = { handN: handAbove('N'), handF: handAbove('F') };
/** Vierfüßlerstand. */
const ALL_FOURS: Pose = { torso: 109, head: 112, aN: 0, fN: 0, aF: 2, fF: 2, tN: 0, sN: -90, tF: 2, sF: -90, ftN: -90, ftF: -90 };
/** Liegestützposition, Arme gestreckt. */
const HIGH_PLANK: Pose = { torso: 110, head: 113, aN: -5, fN: 5, tN: -70, sN: -70, tF: -70, sF: -70, ftN: -5 };
/** Rückenlage, Arme neben dem Körper. */
const LYING: Pose = { torso: -90, head: -91, aN: 88, fN: 88 };

export function bodyweightMotions(M: Record<string, Motion>): Record<string, Motion> {
  const pushPins = M.pushup.pins;
  return {
    // ---- Rumpf ----
    sitUp: {
      label: 'Sit-up', duration: 2600, anchor: 'hip', at: [CX + 6, G - 8], props: [],
      pins: { handN: headHand, handF: headHand },
      frames: [
        { torso: -89, head: -92, aN: 170, fN: 250, tN: 135, sN: 22, tF: 131, sF: 22 },
        { torso: -168, head: -182, aN: 80, fN: 190, tN: 135, sN: 22, tF: 131, sF: 22, bend: 5 },
      ],
    },
    reverseCrunch: {
      label: 'Reverse crunch', duration: 2400, anchor: 'shoulder', at: [66, G - 8], props: [],
      frames: [
        { ...LYING, tN: 176, sN: 88, ftN: 130 },
        { torso: -64, head: -91, aN: 88, fN: 88, tN: 222, sN: 136, ftN: 170, bend: 6 },
      ],
    },
    flutterKicks: {
      label: 'Flutter kicks', duration: 800, anchor: 'hip', at: [CX - 6, G - 8], props: [],
      frames: (() => {
        const a: Pose = { torso: -92, head: -108, aN: 88, fN: 88, aF: 88, fF: 88, tN: 122, sN: 122, ftN: 130, tF: 99, sF: 99, ftF: 108 };
        return [a, swapSides(a)];
      })(),
    },
    heelTaps: {
      label: 'Heel taps', duration: 1800, anchor: 'hip', at: [CX - 4, G - 8], props: [],
      frames: (() => {
        const a: Pose = { torso: -106, head: -128, bend: 5, aN: 78, fN: 84, aF: 62, fF: 76, tN: 140, sN: 24, tF: 136, sF: 24 };
        return [a, { ...a, torso: -112, aN: 58, fN: 74, aF: 80, fF: 85 }];
      })(),
    },
    toeTouchCrunch: {
      label: 'Toe touches', duration: 2000, anchor: 'hip', at: [CX + 8, G - 8], props: [],
      frames: [
        { torso: -92, head: -94, aN: 176, fN: 176, tN: 176, sN: 178, ftN: 160 },
        { torso: -124, head: -140, aN: 142, fN: 142, tN: 176, sN: 178, ftN: 160, bend: 6 },
      ],
    },
    seatedKneeTuck: {
      label: 'Seated knee tucks', duration: 1900, anchor: 'hip', at: [CX - 14, G - 8], props: [],
      pins: { handN: [CX - 42, G - 3], handF: [CX - 44, G - 3] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: -136, head: -146, aN: -30, fN: -10, tN: 104, sN: 100, ftN: 120 },
        { torso: -156, head: -168, aN: -30, fN: -10, tN: 150, sN: 60, ftN: 110, bend: 3 },
      ],
    },
    lSit: {
      label: 'L-sit', duration: 3000, anchor: 'handN', at: [CX - 16, G - 28], props: ['parallettes'],
      frames: [
        { torso: 180, aN: 2, fN: 2, aF: -2, fF: -2, tN: 90, sN: 90, ftN: 110 },
        { torso: 178, aN: 3, fN: 3, aF: -1, fF: -1, tN: 95, sN: 95, ftN: 115 },
      ],
    },
    boatHold: {
      label: 'Boat hold', duration: 3200, anchor: 'hip', at: [CX - 8, G - 8], props: [],
      frames: [
        { torso: -140, head: -148, aN: 88, fN: 88, aF: 86, fF: 86, tN: 128, sN: 128, ftN: 140 },
        { torso: -144, head: -152, aN: 90, fN: 90, aF: 88, fF: 88, tN: 133, sN: 133, ftN: 145 },
      ],
    },
    dragonFlag: {
      label: 'Dragon flag', duration: 3600, anchor: 'shoulder', at: [88, G - 71], props: ['benchHigh'],
      pins: { handN: [64, G - 66], handF: [64, G - 66] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: -38, head: -91, aN: 250, fN: 270, tN: 142, sN: 142, ftN: 145 },
        { torso: -80, head: -91, aN: 250, fN: 270, tN: 100, sN: 100, ftN: 110 },
      ],
    },
    highPlank: {
      label: 'High plank', duration: 3000, anchor: 'toeN', at: [38, G - 3], props: [], pins: pushPins,
      frames: [HIGH_PLANK, { ...HIGH_PLANK, torso: 112, head: 115, tN: -68, sN: -68, tF: -68, sF: -68 }],
    },
    reversePlank: {
      label: 'Reverse plank', duration: 3200, anchor: 'ankleN', at: [180, G - 5], props: [],
      pins: { handN: [74, G - 3], handF: [76, G - 3] },
      frames: [
        { torso: -113, head: -117, aN: 4, fN: -4, tN: 66, sN: 66, tF: 66, sF: 66, ftN: 150 },
        { torso: -115, head: -120, aN: 4, fN: -4, tN: 64, sN: 64, tF: 64, sF: 64, ftN: 150 },
      ],
    },
    shoulderTaps: {
      label: 'Shoulder taps', duration: 2000, anchor: 'toeN', at: [38, G - 3], props: [],
      frames: (() => {
        const both: Pose = { ...HIGH_PLANK, aF: -4, fF: 4 };
        return [both, { ...both, aN: 28, fN: 200 }, both, { ...both, aF: 28, fF: 200 }];
      })(),
    },
    plankUpDown: {
      label: 'Up-down plank', duration: 3200, anchor: 'toeN', at: [38, G - 3], props: [], pins: HANDS_ABOVE,
      frames: (() => {
        const low: Pose = { ...HIGH_PLANK, torso: 97, head: 100, aN: 2, fN: 90, aF: 0, fF: 90, tN: -83, sN: -83, tF: -83, sF: -83 };
        const half: Pose = { ...HIGH_PLANK, torso: 102, head: 105, aN: -30, fN: 14, aF: 4, fF: 74, tN: -78, sN: -78, tF: -78, sF: -78 };
        return [low, half, { ...HIGH_PLANK, aF: -5, fF: 5 }, half];
      })(),
    },
    sidePlankDips: variant(M.sidePlank, { label: 'Side plank hip lifts', duration: 2200, frames: [
      { ...M.sidePlank.frames[1], torso: 98, head: 100, tN: -72, sN: -72, tF: -71, sF: -71 },
      { ...M.sidePlank.frames[1], torso: 114, head: 112, tN: -82, sN: -82, tF: -81, sF: -81 },
    ] }),
    bearPlank: {
      label: 'Bear plank', duration: 3000, anchor: 'handN', at: [CX + 32, G - 3], props: [],
      pins: { handF: [CX + 30, G - 3] },
      frames: [
        { ...ALL_FOURS, torso: 100, head: 103, tN: 12, sN: -97, tF: 14, sF: -97, ftN: -4, ftF: -4 },
        { ...ALL_FOURS, torso: 103, head: 106, tN: 12, sN: -101, tF: 14, sF: -101, ftN: -4, ftF: -4 },
      ],
    },
    bearCrawl: {
      label: 'Bear crawl', duration: 1500, anchor: 'hip', at: [CX - 22, G - 50], props: [],
      pins: { ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
      frames: (() => {
        const a: Pose = { torso: 95, head: 98, aN: 22, fN: 14, aF: -16, fF: -8, tN: -2, sN: -52, ftN: -4, tF: 40, sF: -40, ftF: -4 };
        return [a, swapSides(a)];
      })(),
    },
    crabWalk: {
      label: 'Crab walk', duration: 1500, anchor: 'hip', at: [CX - 6, G - 30], props: [],
      frames: (() => {
        const a: Pose = { torso: -116, head: -132, aN: -14, fN: -10, aF: 6, fF: 10, tN: 100, sN: 2, tF: 88, sF: 24, ftN: 90, ftF: 90 };
        return [a, swapSides(a)];
      })(),
    },
    inchworm: {
      label: 'Inchworm', duration: 5200, anchor: 'ankleN', at: [54, G - 3], props: [], pins: HANDS_ABOVE, pinSide: { handN: 1, handF: 1 },
      frames: (() => {
        const fold = pose({ torso: 42, head: 26, bend: 4, aN: 12, fN: 10, aF: 8, fF: 6, tN: -6, sN: 0, tF: -7, sF: 0 });
        const mid = pose({ torso: 74, head: 70, aN: 40, fN: 38, aF: 24, fF: 26, tN: -44, sN: -36, tF: -45, sF: -37, ftN: 70, at: [54, G - 6] });
        const plank = pose({ torso: 110, head: 113, aN: 4, fN: 4, aF: 0, fF: 0, tN: -70, sN: -70, tF: -70, sF: -70, ftN: -5, at: [54, G - 13] });
        return [pose({}), fold, mid, plank, mid, fold];
      })(),
    },
    // ---- Liegestütze ----
    kneePushup: {
      label: 'Knee push-up', duration: 2200, anchor: 'kneeN', at: [66, G - 4], props: [],
      pins: { handN: [146, G - 3], handF: [144, G - 3] },
      frames: [
        { torso: 124, head: 126, aN: -5, fN: 5, tN: -56, sN: -118, tF: -56, sF: -116, ftN: -160 },
        { torso: 100, head: 103, aN: -55, fN: 12, tN: -80, sN: -118, tF: -80, sF: -116, ftN: -160 },
      ],
    },
    inclinePushup: {
      label: 'Incline push-up', duration: 2200, anchor: 'toeN', at: [44, G - 3], props: ['box'],
      pins: { handN: [140, G - 39], handF: [138, G - 39] },
      frames: [
        { torso: 132, head: 134, aN: 10, fN: 20, tN: -48, sN: -48, tF: -48, sF: -48, ftN: 5 },
        { torso: 117, head: 120, aN: -50, fN: 40, tN: -63, sN: -63, tF: -63, sF: -63, ftN: 0 },
      ],
    },
    wallPushup: {
      label: 'Wall push-up', duration: 2200, anchor: 'ankleN', at: [142, G - 3], props: ['wall'],
      pins: { handN: [204, G - 108], handF: [204, G - 110] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        pose({ torso: 172, head: 172, aN: 80, fN: 95, tN: -8, sN: -8, tF: -8, sF: -8 }),
        pose({ torso: 160, head: 160, aN: 20, fN: 120, tN: -20, sN: -20, tF: -20, sF: -20, ftN: 72 }),
      ],
    },
    pikePushup: {
      label: 'Pike push-up', duration: 2600, anchor: 'toeN', at: [58, G - 3], props: [],
      pins: { handN: [136, G - 3], handF: [134, G - 3] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: 52, head: 44, aN: 40, fN: 34, tN: -34, sN: -34, tF: -34, sF: -34, ftN: 20 },
        { torso: 38, head: 40, aN: -30, fN: 70, tN: -28, sN: -40, tF: -28, sF: -40, ftN: 20 },
      ],
    },
    clapPushup: {
      label: 'Clap push-up', duration: 1500, anchor: 'toeN', at: [38, G - 3], props: [], pins: HANDS_ABOVE,
      frames: [
        { ...M.pushup.frames[1], aF: -55, fF: 12 },
        { ...HIGH_PLANK, torso: 116, head: 119, tN: -64, sN: -64, tF: -64, sF: -64, aN: 0, fN: 30, aF: 0, fF: 30 },
        { ...HIGH_PLANK, torso: 118, head: 121, tN: -62, sN: -62, tF: -62, sF: -62, aN: -20, fN: 60, aF: -20, fF: 60 },
        { ...HIGH_PLANK, aF: -5, fF: 5 },
      ],
    },
    hinduPushup: {
      label: 'Hindu push-up', duration: 3400, anchor: 'toeN', at: [50, G - 3], props: [],
      pins: { handN: [142, G - 3], handF: [140, G - 3] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: 58, head: 50, aN: 44, fN: 40, tN: -36, sN: -36, tF: -36, sF: -36, ftN: 20 },
        { torso: 92, head: 96, aN: -50, fN: 20, tN: -80, sN: -80, tF: -80, sF: -80, ftN: -5 },
        { torso: 134, head: 160, aN: -6, fN: 4, tN: -86, sN: -84, tF: -86, sF: -84, ftN: -20, bend: -5 },
        { torso: 92, head: 96, aN: -50, fN: 20, tN: -78, sN: -78, tF: -78, sF: -78, ftN: -5 },
      ],
    },
    spidermanPushup: {
      label: 'Spiderman push-up', duration: 3600, anchor: 'toeF', at: [38, G - 3], props: [], pins: { ...pushPins, ankleN: aboveFloor('N') },
      frames: (() => {
        const [up, down] = M.pushup.frames.map((f) => ({ ...f, ftF: -5 }));
        return [up, { ...down, tN: 100, thN: 0.62, sN: -86, ftN: -88 }];
      })(),
    },
    scapPushup: {
      label: 'Scapular push-up', duration: 2000, anchor: 'toeN', at: [38, G - 3], props: [], pins: pushPins,
      frames: [{ ...HIGH_PLANK, torso: 107, head: 104, bend: -2 }, { ...HIGH_PLANK, torso: 112, head: 118, bend: 6 }],
    },
    bodyweightTriceps: {
      label: 'Bodyweight triceps extension', duration: 2600, anchor: 'toeN', at: [36, G - 3], props: ['rackBarLow'],
      pins: { handN: [152, G - 60], handF: [152, G - 60] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: 138, head: 138, aN: 70, fN: 70, tN: -42, sN: -42, tF: -42, sF: -42, ftN: 10 },
        { torso: 118, head: 116, aN: 90, fN: 180, tN: -62, sN: -62, tF: -62, sF: -62, ftN: 0 },
      ],
    },
    wallHandstand: {
      label: 'Wall handstand hold', duration: 3200, anchor: 'handN', at: [168, G - 3], props: ['wall'],
      frames: [M.handstandPushup.frames[0], { ...M.handstandPushup.frames[0], torso: -11, head: -5, tN: 167, sN: 167, tF: 166, sF: 166 }],
    },
    // ---- Zug ----
    hangingKneeRaise: {
      label: 'Hanging knee raise', duration: 2400, anchor: 'handN', at: [CX, 20], props: ['pullBar'],
      frames: [
        pose({ aN: 178, fN: 178, aF: 174, fF: 174, tN: 4, sN: 0, tF: 0, sF: -4 }),
        pose({ torso: 188, aN: 176, fN: 178, aF: 172, fF: 174, tN: 116, sN: 14, tF: 112, sF: 12, ftN: 100, bend: 3 }),
      ],
    },
    deadHang: {
      label: 'Dead hang', duration: 3600, anchor: 'handN', at: [CX, 20], props: ['pullBar'],
      frames: [
        pose({ torso: 178, aN: 178, fN: 178, aF: 174, fF: 174, tN: 5, sN: 0, tF: 1, sF: -4 }),
        pose({ torso: 181, aN: 179, fN: 180, aF: 175, fF: 176, tN: 1, sN: -4, tF: -3, sF: -8 }),
      ],
    },
    scapPullup: {
      label: 'Scapular pull-up', duration: 2200, anchor: 'handN', at: [CX, 20], props: ['pullBar'],
      frames: [
        pose({ aN: 178, fN: 178, aF: 174, fF: 174, shrug: 6, tN: 6, sN: -20, tF: 2, sF: -24 }),
        pose({ torso: 187, aN: 172, fN: 176, aF: 168, fF: 172, shrug: -4, tN: 12, sN: -14, tF: 8, sF: -18 }),
      ],
    },
    negativePullup: variant(M.pullup, { label: 'Negative pull-up', duration: 5200, frames: [
      M.pullup.frames[1],
      { ...M.pullup.frames[1], aN: 95, fN: 172, aF: 91, fF: 168 },
      { ...M.pullup.frames[1], aN: 140, fN: 174, aF: 136, fF: 170 },
      M.pullup.frames[0],
    ] }),
    muscleUp: {
      label: 'Muscle-up', duration: 3600, anchor: 'handN', at: [CX + 10, 73], props: ['pullBar'],
      pins: { ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
      frames: (() => {
        const hang = pose({ aN: 170, fN: 172, aF: 166, fF: 168, tN: 60, sN: -80, tF: 56, sF: -84, ftN: -60 });
        const pull = pose({ torso: 176, aN: 60, fN: 168, aF: 56, fF: 164, tN: 40, sN: -10, tF: 36, sF: -14 });
        const over = pose({ torso: 150, aN: -74, fN: 30, aF: -78, fF: 26, tN: 24, sN: -14, tF: 20, sF: -18 });
        const support = pose({ torso: 172, aN: 4, fN: 6, aF: 0, fF: 2, tN: 10, sN: -6, tF: 6, sF: -10 });
        return [hang, pull, over, support, over, pull];
      })(),
    },
    proneRaise: {
      label: 'Prone Y-T-W raise', duration: 3000, anchor: 'hip', at: [CX - 16, G - 8], props: [],
      frames: [
        { torso: 90, head: 88, aN: 88, fN: 88, aF: 86, fF: 86, tN: -90, sN: -90, ftN: -90 },
        { torso: 93, head: 94, aN: 122, fN: 122, aF: 118, fF: 118, tN: -90, sN: -90, ftN: -90 },
      ],
    },
    swimmers: {
      label: 'Swimmers', duration: 1400, anchor: 'hip', at: [CX - 14, G - 8], props: [],
      frames: (() => {
        const a: Pose = { torso: 98, head: 104, aN: 118, fN: 118, aF: 90, fF: 90, tN: -90, sN: -90, ftN: -90, tF: -108, sF: -108, ftF: -108 };
        return [a, swapSides(a)];
      })(),
    },
    // ---- Beine ----
    pistolSquat: {
      label: 'Pistol squat', duration: 3200, anchor: 'ankleN', at: [CX - 4, G - 3], props: [],
      frames: [
        pose({ aN: 70, fN: 88, aF: 66, fF: 84, tN: 3, sN: 0, tF: 28, sF: 24, ftF: 110 }),
        pose({ torso: 140, aN: 84, fN: 90, aF: 80, fF: 86, tN: 112, sN: -34, tF: 96, sF: 92, ftF: 160 }),
      ],
    },
    curtsyLunge: {
      label: 'Curtsy lunge', view: 'front', duration: 2600, anchor: 'ankleN', at: [CX - 4, G - 5], props: [],
      frames: [
        { aR: 14, fR: -40, aL: 14, fL: -40, tR: 2, sR: 0, tL: 2, sL: 0 },
        { lean: 4, aR: 24, fR: -40, aL: 24, fL: -40, tR: 34, sR: -10, thN: 0.72, tL: -30, sL: -50, thF: 0.86, shF: 0.84 },
      ],
    },
    jumpingLunge: {
      label: 'Jumping lunge', duration: 2000, anchor: 'hip', at: [CX, G - 50], props: [],
      pins: { ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
      frames: (() => {
        const low = pose({ torso: 174, aN: -30, fN: 50, aF: 34, fF: 110, tN: 74, sN: 2, tF: -14, sF: -84, ftF: 14, at: [CX, G - 45] });
        const air = pose({ aN: 0, fN: 60, aF: 0, fF: 60, tN: 8, sN: -10, tF: -4, sF: -14, ftN: 40, ftF: 40, at: [CX, G - 84] });
        return [low, air, swapSides(low), air];
      })(),
    },
    cossackSquat: {
      label: 'Cossack squat', view: 'front', duration: 4200, anchor: 'ground', at: GROUND_AT, props: [],
      frames: (() => {
        const mid: Pose = { aR: 20, fR: -60, aL: 20, fL: -60, tR: 40, sR: 40, tL: 40, sL: 40 };
        return [mid, { ...mid, lean: -8, tR: 88, sR: -8, thN: 0.9, tL: 60, sL: 60 }, mid, { ...mid, lean: 8, tL: 88, sL: -8, thF: 0.9, tR: 60, sR: 60 }];
      })(),
    },
    sumoSquat: {
      label: 'Sumo squat', view: 'front', duration: 2600, anchor: 'ground', at: GROUND_AT, props: [],
      frames: [
        { aR: 20, fR: -50, aL: 20, fL: -50, tR: 34, sR: 18, tL: 34, sL: 18 },
        { aR: 20, fR: -50, aL: 20, fL: -50, tR: 78, sR: 4, tL: 78, sL: 4 },
      ],
    },
    deepSquatHold: {
      label: 'Deep squat hold', duration: 3600, anchor: 'ankleN', at: [CX, G - 3], props: [],
      frames: [
        pose({ torso: 158, head: 168, aN: 40, fN: 120, aF: 36, fF: 116, tN: 118, sN: -30, tF: 114, sF: -28 }),
        pose({ torso: 163, head: 172, aN: 42, fN: 122, aF: 38, fF: 118, tN: 116, sN: -30, tF: 112, sF: -28 }),
      ],
    },
    stepDown: {
      label: 'Step-down', duration: 3200, anchor: 'ankleN', at: [174, G - 39], props: ['box'],
      frames: [
        pose({ aN: 20, fN: 40, aF: 16, fF: 36, tN: 3, sN: 0, tF: 16, sF: 8, ftF: 100 }),
        pose({ torso: 162, aN: 40, fN: 58, aF: 36, fF: 54, tN: 84, sN: -36, tF: 24, sF: 22, ftF: 95 }),
      ],
    },
    donkeyKick: {
      label: 'Donkey kick', duration: 2000, anchor: 'handN', at: [CX + 34, G - 3], props: [],
      pins: { handF: [CX + 32, G - 3] },
      frames: [ALL_FOURS, { ...ALL_FOURS, tN: -98, sN: -184, ftN: -96 }],
    },
    fireHydrant: {
      // Das Knie geht zur Seite, also auf den Betrachter zu: Oberschenkel verkürzt, Unterschenkel hebt sich
      label: 'Fire hydrant', duration: 2200, anchor: 'handN', at: [CX + 34, G - 3], props: [],
      pins: { handF: [CX + 32, G - 3] },
      frames: [ALL_FOURS, { ...ALL_FOURS, tN: 30, thN: 0.42, sN: -88, ftN: -88 }],
    },
    clamshell: {
      label: 'Clamshell', duration: 2200, anchor: 'hip', at: [CX - 6, G - 10], props: [],
      frames: (() => {
        const closed: Pose = { torso: -92, head: -96, aN: 84, fN: 88, aF: 268, fF: 268, tN: 96, sN: 86, tF: 90, sF: 84, ftN: 90, ftF: 90, thN: 0.75, thF: 0.75, shN: 0.55, shF: 0.55 };
        return [closed, { ...closed, tN: 142, sN: 52, thN: 0.8, shN: 0.95 }];
      })(),
    },
    sideLegRaise: {
      label: 'Side-lying leg raise', duration: 2200, anchor: 'hip', at: [CX - 8, G - 10], props: [],
      frames: (() => {
        const down: Pose = { torso: -92, head: -102, aN: 80, fN: 84, faN: 0.6, aF: 262, fF: 190, faF: 0.6, tN: 92, sN: 92, tF: 86, sF: 86, ftN: 92, ftF: 86 };
        return [down, { ...down, tN: 130, sN: 130, ftN: 130 }];
      })(),
    },
    bridgeMarch: {
      label: 'Glute bridge march', duration: 3000, anchor: 'shoulder', at: [86, G - 10], props: [],
      frames: (() => {
        const up = { ...M.bridge.frames[1], aF: 104, fF: 92, ftN: 90, ftF: 90 };
        return [up, { ...up, tN: 172, sN: 80, ftN: 130 }, up, { ...up, tF: 172, sF: 80, ftF: 130 }];
      })(),
    },
    elevatedBridge: {
      label: 'Feet-elevated glute bridge', duration: 2400, anchor: 'shoulder', at: [64, G - 8], props: ['benchHeels'],
      pins: { ankleN: [154, G - 47], ankleF: [156, G - 47] },
      frames: [
        { torso: -92, head: -92, aN: 90, fN: 90, tN: 150, sN: 60, ftN: 160 },
        { torso: -62, head: -80, aN: 98, fN: 90, tN: 118, sN: 84, ftN: 160 },
      ],
    },
    slidingLegCurl: {
      label: 'Sliding leg curl', duration: 3000, anchor: 'shoulder', at: [66, G - 9], props: [],
      pins: { ankleN: aboveFloor('N'), ankleF: aboveFloor('F') },
      frames: [
        { torso: -60, head: -72, aN: 102, fN: 92, tN: 92, sN: -6, tF: 90, sF: -4, ftN: 90 },
        { torso: -83, head: -88, aN: 94, fN: 92, tN: 86, sN: 84, tF: 85, sF: 83, ftN: 140 },
      ],
    },
    // ---- Sprünge und Kondition ----
    tuckJump: {
      label: 'Tuck jump', duration: 1700, anchor: 'ground', at: GROUND_AT, props: [],
      frames: [
        pose({ torso: 150, aN: -40, fN: -20, aF: -44, fF: -24, tN: 60, sN: -22, tF: 56, sF: -22, at: [CX, G] }),
        pose({ aN: 90, fN: 120, aF: 86, fF: 116, tN: 10, sN: -6, tF: 6, sF: -8, ftN: 40, ftF: 40, at: [CX, G - 14] }),
        pose({ torso: 172, aN: 80, fN: 90, aF: 76, fF: 86, tN: 126, sN: 10, tF: 122, sF: 8, ftN: 70, ftF: 70, at: [CX, G - 42] }),
        pose({ aN: 60, fN: 90, aF: 56, fF: 86, tN: 14, sN: -8, tF: 10, sF: -10, ftN: 50, ftF: 50, at: [CX, G - 8] }),
      ],
    },
    starJump: {
      label: 'Star jump', view: 'front', duration: 1700, anchor: 'ground', at: GROUND_AT, props: [],
      frames: [
        { aR: 20, fR: -10, aL: 20, fL: -10, tR: 34, sR: -20, thighScale: 0.7 },
        { aR: 130, fR: 136, aL: 130, fL: 136, tR: 36, sR: 36, at: [CX, G - 24] },
      ],
    },
    lateralHops: {
      label: 'Lateral line hops', view: 'front', duration: 1200, anchor: 'ground', at: GROUND_AT, props: ['floorLine'],
      frames: (() => {
        const land = (x: number): Pose => ({ aR: 26, fR: -50, aL: 26, fL: -50, tR: 20, sR: -14, thighScale: 0.8, at: [CX + x, G] });
        const air: Pose = { aR: 40, fR: -20, aL: 40, fL: -20, tR: 8, sR: 0, at: [CX, G - 16] };
        return [land(-24), air, land(24), air];
      })(),
    },
    highKnees: {
      label: 'High knees', duration: 760, anchor: 'ground', at: GROUND_AT, props: [],
      frames: (() => {
        const a = pose({ torso: 176, aN: -34, fN: 50, aF: 34, fF: 116, tN: 96, sN: -4, ftN: 80, tF: -2, sF: -4, ftF: 80 });
        const mid = pose({ torso: 176, aN: 0, fN: 84, aF: 0, fF: 84, tN: 44, sN: -26, ftN: 60, tF: 44, sF: -26, ftF: 60, at: [CX, G - 6] });
        return [a, mid, swapSides(a), mid];
      })(),
    },
    buttKicks: {
      label: 'Butt kicks', duration: 760, anchor: 'ground', at: GROUND_AT, props: [],
      frames: (() => {
        const a = pose({ torso: 174, aN: 30, fN: 112, aF: -34, fF: 50, tN: 4, sN: -152, ftN: -110, tF: 2, sF: -6, ftF: 80 });
        const mid = pose({ torso: 174, aN: 0, fN: 84, aF: 0, fF: 84, tN: 10, sN: -60, ftN: 0, tF: 10, sF: -60, ftF: 0, at: [CX, G - 6] });
        return [a, mid, swapSides(a), mid];
      })(),
    },
    shadowBoxing: {
      label: 'Shadow boxing', duration: 1400, anchor: 'ground', at: GROUND_AT, props: [],
      frames: (() => {
        const guard = pose({ torso: 172, aN: 34, fN: 146, aF: 44, fF: 142, tN: 22, sN: -14, tF: -14, sF: -28, ftF: 50 });
        return [guard, { ...guard, torso: 166, aN: 88, fN: 90 }, guard, { ...guard, torso: 168, aF: 90, fF: 92 }];
      })(),
    },
    // ---- Beweglichkeit ----
    downwardDog: {
      label: 'Downward dog', duration: 3600, anchor: 'toeN', at: [54, G - 3], props: [],
      pins: { handN: [167, G - 3], handF: [165, G - 3] },
      frames: [
        { torso: 52, head: 46, aN: 52, fN: 50, tN: -36, sN: -36, tF: -36, sF: -36, ftN: 20 },
        { torso: 48, head: 40, aN: 50, fN: 48, tN: -34, sN: -34, tF: -34, sF: -34, ftN: 32 },
      ],
    },
    cobra: {
      label: 'Cobra stretch', duration: 4000, anchor: 'hip', at: [CX - 12, G - 8], props: [],
      pins: { handN: [CX + 32, G - 3], handF: [CX + 30, G - 3] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: 98, head: 98, aN: -40, fN: 20, tN: -90, sN: -90, ftN: -90 },
        { torso: 138, head: 156, aN: -10, fN: 4, tN: -89, sN: -90, ftN: -90, bend: -7 },
      ],
    },
    childPose: {
      label: "Child's pose", duration: 4000, anchor: 'kneeN', at: [CX - 6, G - 4], props: [],
      frames: [
        { torso: 96, head: 84, aN: 82, fN: 86, aF: 80, fF: 86, tN: 58, sN: -90, tF: 58, sF: -90, ftN: -90, bend: 6 },
        { torso: 86, head: 74, aN: 84, fN: 88, aF: 82, fF: 88, tN: 70, sN: -90, tF: 70, sF: -90, ftN: -90, bend: 7 },
      ],
    },
    pigeon: {
      label: 'Pigeon stretch', duration: 4000, anchor: 'hip', at: [CX - 6, G - 14], props: [],
      pins: { handN: [CX + 40, G - 3], handF: [CX + 36, G - 3] }, pinSide: { handN: 1, handF: 1 },
      frames: (() => {
        const up: Pose = { torso: 156, head: 160, aN: 20, fN: 40, tN: 78, sN: -76, shN: 0.6, ftN: -76, tF: -80, sF: -87, ftF: -90 };
        return [up, { ...up, torso: 124, head: 122, fN: 60, bend: 2 }];
      })(),
    },
    quadStretch: {
      label: 'Standing quad stretch', duration: 3600, anchor: 'ankleF', at: [CX, G - 3], props: [],
      pins: { handN: (s) => add(s.ankleN, [0, -2]) }, pinSide: { handN: 1 },
      frames: [
        pose({ torso: 178, aN: -30, fN: -20, aF: 80, fF: 92, tN: 4, sN: -146, ftN: -110, tF: 0, sF: 0, ftF: 90 }),
        pose({ torso: 180, aN: -30, fN: -20, aF: 82, fF: 94, tN: -8, sN: -152, ftN: -116, tF: 0, sF: 0, ftF: 90 }),
      ],
    },
    calfStretch: {
      label: 'Wall calf stretch', duration: 3600, anchor: 'ankleF', at: [116, G - 3], props: ['wall'],
      pins: { handN: [204, G - 100], handF: [204, G - 102] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        pose({ torso: 164, head: 166, aN: 60, fN: 100, tN: 34, sN: -2, tF: -22, sF: -22, ftF: 90, ftN: 90 }),
        pose({ torso: 160, head: 162, aN: 50, fN: 104, tN: 44, sN: -8, tF: -28, sF: -28, ftF: 90, ftN: 90 }),
      ],
    },
    butterfly: {
      label: 'Butterfly stretch', view: 'front', duration: 3000, anchor: 'hip', at: [CX, G - 12], props: [],
      pins: { handN: [CX - 5, G - 8], handF: [CX + 5, G - 8] },
      frames: [
        { aR: 14, fR: -20, aL: 14, fL: -20, tR: 104, sR: -86, thN: 0.9, thF: 0.9, shN: 0.8, shF: 0.8 },
        { aR: 16, fR: -22, aL: 16, fL: -22, tR: 88, sR: -86, thN: 0.9, thF: 0.9, shN: 0.8, shF: 0.8 },
      ],
    },
    armCircles: {
      label: 'Arm circles', duration: 2400, anchor: 'ground', at: GROUND_AT, props: [],
      pins: { handN: circleHand(0), handF: circleHand(-0.12) }, pinSide: { handN: 1, handF: 1 },
      frames: [pose({}), pose({ torso: 179 })],
    },
  };
}
