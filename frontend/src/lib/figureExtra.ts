// Weitere Bewegungen: eigene Animationen für Übungen, die vorher die Bewegung einer anderen Übung gezeigt haben.
// Varianten mit gleicher Ausführung (nur anderes Gerät) nutzen über `technique` die Hinweise der Grundbewegung.

import { aboveFloor, add, CX, GROUND, GROUND_AT, pose, swapSides } from './figurePose';
import type { Motion, Pin, Pose, Pt } from './figurePose';

const G = GROUND;
/** 0 -> 1 -> 0 über einen Zyklus. */
const wave = (phase: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
const BENCH_LEGS = { tN: 80, sN: 2, tF: 78, sF: 2 };
const SEAT_LEGS = { tN: 88, sN: -2, tF: 86, sF: -4 };
const FRONT_SEAT = { tR: 30, sR: -20, thighScale: 0.45 };
const headHand: Pin = (s) => add(s.head, [2, -7]);
/** Arme vor der Brust gekreuzt. */
const chestHand: Pin = (s) => {
  const [dx, dy] = [s.shoulder[0] - s.hip[0], s.shoulder[1] - s.hip[1]];
  const len = Math.hypot(dx, dy) || 1;
  return [s.shoulder[0] - (dx / len) * 8 - (dy / len) * 7, s.shoulder[1] - (dy / len) * 8 + (dx / len) * 7];
};
const kneeHand: Pin = (s) => add(s.kneeF, [-4, -4]);
/** Ferse hebt sich, Zehen bleiben am Boden. */
const toeDown = (x: number): Pin => (s) => [x, G - 3 - (s.toeN[1] - s.ankleN[1])];
const variant = (m: Motion, over: Partial<Motion>, technique?: string): Motion => ({ ...m, ...over, ...(technique ? { technique } : {}) });
/** Alle Posen einer Bewegung mit denselben Zusatzwerten. */
const withPose = (m: Motion, over: Partial<Pose>): Pose[] => m.frames.map((f) => ({ ...f, ...over }));

export function extraMotions(M: Record<string, Motion>): Record<string, Motion> {
  const [squatTop, squatLow] = M.squat.frames;
  const seatAt: Pt = [CX - 14, G - 37];
  return {
    // ---- Kniebeugen ----
    frontSquat: variant(M.squat, { label: 'Front squat', props: ['barbellFront'], frames: [
      { ...squatTop, torso: 180, aN: 84, fN: 212, aF: 80, fF: 210 },
      { ...squatLow, torso: 156, aN: 84, fN: 208, aF: 80, fF: 206, tN: 96, sN: -34, tF: 92, sF: -32 },
    ] }),
    hackSquat: {
      label: 'Hack squat', duration: 2600, anchor: 'hip', at: [118, G - 69], props: ['hackPad'],
      pins: { ankleN: [140, G - 10], ankleF: [140, G - 10] },
      frames: [
        { torso: 200, aN: 30, fN: 170, tN: 40, sN: 0, ftN: 108, at: [119, G - 68] },
        { torso: 200, aN: 30, fN: 170, tN: 100, sN: -30, ftN: 108, at: [130, G - 38] },
      ],
    },
    smithSquat: variant(M.squat, { props: ['smithRailBack', 'barbellBack'] }, 'squat'),
    boxSquat: variant(M.squat, { label: 'Box squat', props: ['boxBehind', 'barbellBack'] }),
    pauseSquat: variant(M.squat, { label: 'Pause squat', duration: 4200, frames: [squatTop, squatLow, squatLow] }),
    safetyBarSquat: variant(M.squat, { frames: [
      { ...squatTop, aN: 30, fN: 150, aF: 26, fF: 148 }, { ...squatLow, aN: 60, fN: 172, aF: 56, fF: 170 },
    ] }, 'squat'),
    dbSquat: variant(M.squat, { label: 'Dumbbell squat', props: ['dumbbells'], frames: [
      pose({ aN: 2, fN: 2, aF: -2, fF: -2 }), { ...squatLow, torso: 144, aN: 0, fN: 0, aF: -3, fF: -3 },
    ] }),
    beltSquat: {
      label: 'Belt squat', duration: 2600, anchor: 'ground', at: [CX - 8, GROUND], props: ['frontRail', 'plateHang'],
      pins: { handN: [150, G - 74], handF: [150, G - 74] },
      frames: [pose({ aN: 40, fN: 70 }), pose({ torso: 160, aN: 40, fN: 80, tN: 84, sN: -30, tF: 80, sF: -28 })],
    },
    sissySquat: {
      label: 'Sissy squat', duration: 3000, anchor: 'toeN', at: [CX + 6, G - 3], props: [],
      frames: [
        pose({ torso: 180, aN: 60, fN: 90, aF: 56, fF: 88, tN: 0, sN: 0, tF: -1, sF: -1 }),
        pose({ torso: 212, head: 200, aN: 70, fN: 95, aF: 66, fF: 92, tN: 34, sN: -56, tF: 33, sF: -56, ftN: 34 }),
      ],
    },
    // ---- Heben ----
    trapBarDeadlift: variant(M.deadlift, { frames: [
      pose({ torso: 134, aN: 2, fN: 2, aF: -2, fF: -2, tN: 78, sN: -26, tF: 74, sF: -24 }), pose({ aN: 2, fN: 2, aF: -2, fF: -2 }),
    ] }, 'deadlift'),
    dbDeadlift: variant(M.deadlift, { props: ['dumbbells'] }, 'deadlift'),
    rackPull: variant(M.deadlift, { label: 'Rack pull', props: ['rackPins', 'barbell'], frames: [
      pose({ torso: 132, aN: 2, fN: 2, aF: -2, fF: -2, tN: 34, sN: -14, tF: 30, sF: -14 }), pose({ aN: 2, fN: 2, aF: -2, fF: -2 }),
    ] }),
    sumoDeadlift: {
      label: 'Sumo deadlift', view: 'front', duration: 2800, anchor: 'ground', at: GROUND_AT, props: ['barbellWide'],
      frames: [
        { torsoScale: 0.62, aR: -6, fR: -6, tR: 68, sR: 0, uaN: 0.98 },
        { aR: -6, fR: -6, tR: 28, sR: 28 },
      ],
    },
    backExtension: {
      label: 'Back extension', duration: 2800, anchor: 'hip', at: [104, G - 58], props: ['hyperBench'],
      pins: { handN: chestHand, handF: chestHand },
      frames: [
        { torso: 58, head: 54, aN: 0, fN: 100, tN: -48, sN: -48, ftN: 0, bend: 4 },
        { torso: 132, head: 130, aN: 60, fN: 180, tN: -48, sN: -48, ftN: 0 },
      ],
    },
    reverseHyper: {
      label: 'Reverse hyperextension', duration: 2600, anchor: 'hip', at: [84, G - 71], props: ['benchHigh'],
      frames: [
        { torso: 90, head: 92, aN: 20, fN: 60, tN: -14, sN: -20, ftN: 40 },
        { torso: 90, head: 92, aN: 20, fN: 60, tN: -92, sN: -90, ftN: -80 },
      ],
    },
    goodMorning: variant(M.rdl, { label: 'Good morning', props: ['barbellBack'], frames: [
      pose({ aN: -60, fN: 165, aF: -56, fF: 162 }),
      pose({ torso: 106, aN: -128, fN: 94, aF: -124, fF: 92, tN: 24, sN: -10, tF: 20, sF: -10 }),
    ] }),
    pullThrough: variant(M.rdl, { label: 'Cable pull-through', at: [CX + 14, GROUND], props: ['cableBackLow'], frames: [
      pose({ torso: 104, aN: -34, fN: -34, aF: -36, fF: -36, tN: 26, sN: -12, tF: 22, sF: -12 }),
      pose({ torso: 184, aN: 10, fN: 14, aF: 8, fF: 12 }),
    ] }),
    dbRdl: variant(M.rdl, { props: ['dumbbells'] }, 'rdl'),
    // ---- Drücken ----
    smithBench: variant(M.bench, { props: ['bench', 'smithRail', 'barbell'] }, 'bench'),
    declineBench: {
      label: 'Decline press', duration: 2400, anchor: 'hip', at: [126, G - 50], props: ['benchDecline', 'barbell'],
      frames: [
        { torso: -72, head: -72, aN: 178, fN: 180, tN: 104, sN: 12, ftN: 80 },
        { torso: -72, head: -72, aN: 72, fN: 180, tN: 104, sN: 12, ftN: 80 },
      ],
    },
    declineDbBench: {
      label: 'Decline press', duration: 2400, anchor: 'hip', at: [126, G - 50], props: ['benchDecline', 'dumbbells'], technique: 'declineBench',
      frames: [
        { torso: -72, head: -72, aN: 178, fN: 180, aF: 174, fF: 178, tN: 104, sN: 12, ftN: 80 },
        { torso: -72, head: -72, aN: 72, fN: 180, aF: 68, fF: 178, tN: 104, sN: 12, ftN: 80 },
      ],
    },
    floorPress: {
      label: 'Floor press', duration: 2400, anchor: 'hip', at: [120, G - 8], props: ['barbell'],
      frames: [
        { torso: -90, head: -91, aN: 180, fN: 180, aF: 176, fF: 176, tN: 134, sN: 22, tF: 130, sF: 22 },
        { torso: -90, head: -91, aN: 84, fN: 180, aF: 82, fF: 178, tN: 134, sN: 22, tF: 130, sF: 22 },
      ],
    },
    inclineDbBench: variant(M.inclineBench, { props: ['benchIncline', 'dumbbells'] }, 'inclineBench'),
    inclineChestPress: variant(M.seatedChestPress, { props: ['machineSeat'], frames: [
      { torso: 198, aN: -20, fN: 122, aF: -24, fF: 118, ...SEAT_LEGS }, { torso: 198, aN: 122, fN: 122, aF: 118, fF: 118, ...SEAT_LEGS },
    ] }, 'seatedChestPress'),
    smithSeatedPress: variant(M.seatedPress, { props: ['machineSeat', 'smithRail', 'barbell'] }, 'ohp'),
    ezSkull: variant(M.skullCrusher, { props: ['bench', 'barbell'] }, 'skullCrusher'),
    pullover: {
      label: 'Pullover', duration: 2800, anchor: 'hip', at: [132, G - 40], props: ['bench', 'dumbbellOne'],
      frames: [
        { torso: -90, head: -95, aN: 176, fN: 184, ...BENCH_LEGS },
        { torso: -90, head: -95, aN: 246, fN: 262, ...BENCH_LEGS },
      ],
    },
    // ---- Rudern, Ziehen ----
    tbarRow: variant(M.row, { props: ['tbar'] }, 'row'),
    pendlayRow: variant(M.row, { label: 'Pendlay row', frames: [
      pose({ torso: 101, aN: 2, fN: 2, aF: -2, fF: -2, tN: 54, sN: -27, tF: 50, sF: -27 }),
      pose({ torso: 103, aN: -72, fN: 2, aF: -76, fF: -2, tN: 54, sN: -27, tF: 50, sF: -27 }),
    ] }),
    singleArmRow: {
      label: 'Single-arm row', duration: 2200, anchor: 'hip', at: [92, G - 69], props: ['benchRow', 'dumbbellN'],
      pins: { handF: [150, G - 43], ankleN: [90, G - 3] },
      frames: [
        { torso: 104, head: 106, aN: 2, fN: 2, aF: 10, fF: 10, tN: 6, sN: -4, tF: 36, sF: -90, ftF: -90 },
        { torso: 104, head: 106, aN: -76, fN: 4, aF: 10, fF: 10, tN: 6, sN: -4, tF: 36, sF: -90, ftF: -90 },
      ],
    },
    meadowsRow: variant(M.row, { props: ['tbarN'], pins: { handF: kneeHand }, frames: [
      pose({ torso: 116, aN: -6, fN: -6, aF: 30, fF: 0, tN: 20, sN: -14, tF: 50, sF: -8 }),
      pose({ torso: 116, aN: -74, fN: -6, aF: 30, fF: 0, tN: 20, sN: -14, tF: 50, sF: -8 }),
    ] }, 'singleArmRow'),
    chestSupportedRow: {
      label: 'Chest-supported row', duration: 2200, anchor: 'hip', at: [78, G - 48], props: ['inclinePad', 'dumbbells'],
      frames: [
        { torso: 128, head: 132, aN: 2, fN: 2, aF: -2, fF: -2, tN: -4, sN: -72, ftN: -62 },
        { torso: 128, head: 132, aN: -64, fN: 4, aF: -68, fF: 0, tN: -4, sN: -72, ftN: -62 },
      ],
    },
    sealRow: {
      label: 'Seal row', duration: 2200, anchor: 'hip', at: [92, G - 71], props: ['benchHigh', 'dumbbells'], technique: 'chestSupportedRow',
      frames: [
        { torso: 90, head: 94, aN: 2, fN: 2, aF: -2, fF: -2, tN: -90, sN: -96, ftN: -80 },
        { torso: 90, head: 94, aN: -74, fN: 2, aF: -78, fF: -2, tN: -90, sN: -96, ftN: -80 },
      ],
    },
    machineRow: {
      label: 'Machine row', duration: 2400, anchor: 'hip', at: [CX - 30, G - 37], props: ['seat', 'chestPadLever'],
      frames: [
        { torso: 176, aN: 88, fN: 88, aF: 84, fF: 84, ...SEAT_LEGS },
        { torso: 180, aN: -48, fN: 86, aF: -52, fF: 82, ...SEAT_LEGS },
      ],
    },
    assistedPullup: variant(M.pullup, { props: ['pullBar', 'kneePad'], frames: [
      pose({ aN: 176, fN: 176, aF: 172, fF: 172, tN: 4, sN: -78, tF: 2, sF: -78, ftN: -80 }),
      pose({ aN: 48, fN: 172, aF: 44, fF: 168, tN: 4, sN: -78, tF: 2, sF: -78, ftN: -80 }),
    ] }, 'pullup'),
    weightedPullup: variant(M.pullup, { props: ['pullBar', 'plateHang'] }, 'pullup'),
    machinePulldown: variant(M.pulldown, { props: ['seat', 'leverTop'] }, 'pulldown'),
    singleArmPulldown: variant(M.pulldown, { props: ['seat', 'cableTopN'], frames: withPose(M.pulldown, { aF: 18, fF: 70 }) }, 'pulldown'),
    pulloverMachine: {
      label: 'Pullover machine', duration: 2600, anchor: 'hip', at: seatAt, props: ['machineSeat'], technique: 'straightArm',
      frames: [
        { torso: 182, aN: 172, fN: 196, aF: 168, fF: 192, ...SEAT_LEGS },
        { torso: 182, aN: 34, fN: 60, aF: 30, fF: 56, ...SEAT_LEGS },
      ],
    },
    // ---- Arme ----
    cableCurl: variant(M.curl, { at: [CX - 14, GROUND], props: ['cableLowFront'] }, 'curl'),
    concentrationCurl: {
      label: 'Concentration curl', duration: 2400, anchor: 'hip', at: [CX - 26, G - 37], props: ['seat', 'dumbbellN'],
      pins: { handF: kneeHand },
      frames: [
        { torso: 132, head: 126, aN: 6, fN: 4, aF: 40, fF: 60, ...SEAT_LEGS },
        { torso: 132, head: 126, aN: 8, fN: 146, aF: 40, fF: 60, ...SEAT_LEGS },
      ],
    },
    inclineCurl: {
      label: 'Incline curl', duration: 2400, anchor: 'hip', at: [CX, G - 37], props: ['seat', 'backPad', 'dumbbells'],
      frames: [
        { torso: 216, head: 210, aN: -2, fN: 0, aF: -6, fF: -4, ...SEAT_LEGS },
        { torso: 216, head: 210, aN: 2, fN: 142, aF: -2, fF: 138, ...SEAT_LEGS },
      ],
    },
    spiderCurl: {
      label: 'Spider curl', duration: 2400, anchor: 'hip', at: [78, G - 48], props: ['inclinePad', 'dumbbells'],
      frames: [
        { torso: 130, head: 134, aN: 2, fN: 2, aF: -2, fF: -2, tN: -4, sN: -72, ftN: -62 },
        { torso: 130, head: 134, aN: 4, fN: 136, aF: 0, fF: 132, tN: -4, sN: -72, ftN: -62 },
      ],
    },
    bayesianCurl: variant(M.curl, { label: 'Bayesian curl', at: [CX + 10, GROUND], props: ['cableBackLowN'], frames: [
      pose({ torso: 174, aN: -30, fN: -24, aF: 2, fF: 10, tN: 14, sN: -4, tF: -12, sF: -10 }),
      pose({ torso: 174, aN: -20, fN: 134, aF: 2, fF: 10, tN: 14, sN: -4, tF: -12, sF: -10 }),
    ] }),
    preacherCurl: {
      label: 'Preacher curl', duration: 2400, anchor: 'hip', at: [CX - 26, G - 40], props: ['seat', 'preacherPad', 'barbell'],
      frames: [
        { torso: 164, head: 160, aN: 52, fN: 54, aF: 50, fF: 52, tN: 84, sN: -2, tF: 82, sF: -4 },
        { torso: 164, head: 160, aN: 52, fN: 172, aF: 50, fF: 170, tN: 84, sN: -2, tF: 82, sF: -4 },
      ],
    },
    seatedDip: {
      label: 'Seated dip machine', duration: 2200, anchor: 'hip', at: seatAt, props: ['machineSeat', 'seatedDipFrame'],
      frames: [
        { torso: 180, aN: -62, fN: 52, aF: -64, fF: 50, ...SEAT_LEGS },
        { torso: 176, aN: 4, fN: 4, aF: 2, fF: 2, ...SEAT_LEGS },
      ],
    },
    singleArmPushdown: variant(M.pushdown, { frames: withPose(M.pushdown, { aF: -30, fF: 50 }) }, 'pushdown'),
    tricepsKickback: {
      label: 'Triceps kickback', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
      frames: [
        pose({ torso: 112, aN: -72, fN: 6, aF: -75, fF: 3, tN: 28, sN: -12, tF: 24, sF: -12 }),
        pose({ torso: 112, aN: -72, fN: -74, aF: -75, fF: -77, tN: 28, sN: -12, tF: 24, sF: -12 }),
      ],
    },
    overheadCable: {
      label: 'Overhead cable extension', duration: 2400, anchor: 'ground', at: [CX + 6, GROUND], props: ['cableBackHigh'], technique: 'overheadExt',
      frames: [
        pose({ torso: 158, aN: 146, fN: 268, aF: 142, fF: 264, tN: 26, sN: -6, tF: -22, sF: -26 }),
        pose({ torso: 158, aN: 142, fN: 136, aF: 138, fF: 132, tN: 26, sN: -6, tF: -22, sF: -26 }),
      ],
    },
    wristRoller: {
      label: 'Wrist roller', duration: 3600, anchor: 'ground', at: [CX - 16, GROUND], props: ['rollerWeight'],
      frames: [0, 1, 2, 3].map((i) => pose({ aN: 84, fN: i % 2 ? 96 : 82, aF: 82, fF: i % 2 ? 80 : 96 })),
    },
    // ---- Schultern ----
    cableFrontRaise: variant(M.frontRaise, { at: [CX + 10, GROUND], props: ['cableBackLow'] }, 'frontRaise'),
    plateRaise: variant(M.frontRaise, { props: ['plateHands'] }, 'frontRaise'),
    barbellShrug: variant(M.shrug, { props: ['barbell'] }, 'shrug'),
    machineLateralRaise: {
      label: 'Lateral raise', view: 'front', duration: 2200, anchor: 'hip', at: [CX, G - 46], props: ['frontSeat'], technique: 'lateralRaise',
      frames: [{ aR: 10, fR: 6, faN: 0.35, ...FRONT_SEAT }, { aR: 90, fR: 90, faN: 0.35, ...FRONT_SEAT }],
    },
    cableLateralRaise: {
      label: 'Lateral raise', view: 'front', duration: 2200, anchor: 'ground', at: GROUND_AT, props: ['cableLowCross'], technique: 'lateralRaise',
      frames: [{ aR: -8, fR: -22, aL: 24, fL: -40, tR: 5, sR: 0 }, { aR: 88, fR: 92, aL: 24, fL: -40, tR: 5, sR: 0 }],
    },
    yRaise: {
      label: 'Y-raise', view: 'front', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['dumbbells'],
      frames: [{ aR: 6, fR: 4, tR: 5, sR: 0 }, { aR: 146, fR: 148, tR: 5, sR: 0 }],
    },
    reverseFly: {
      label: 'Reverse fly', view: 'front', duration: 2300, anchor: 'hip', at: [CX, G - 46], props: ['frontSeat'],
      frames: [{ aR: 78, fR: -84, uaN: 0.5, faN: 0.95, ...FRONT_SEAT }, { aR: 90, fR: 92, ...FRONT_SEAT }],
    },
    cableReverseFly: {
      label: 'Reverse fly', view: 'front', duration: 2300, anchor: 'ground', at: GROUND_AT, props: ['cablesMid'], technique: 'reverseFly',
      frames: [{ aR: 60, fR: -84, uaN: 0.6, tR: 8, sR: -4 }, { aR: 88, fR: 90, tR: 8, sR: -4 }],
    },
    bandPullApart: {
      label: 'Band pull-apart', view: 'front', duration: 2100, anchor: 'ground', at: GROUND_AT, props: ['bandHands'], technique: 'reverseFly',
      frames: [{ aR: 78, fR: 80, uaN: 0.3, faN: 0.3, tR: 5, sR: 0 }, { aR: 90, fR: 91, tR: 5, sR: 0 }],
    },
    // ---- Brust: Fliegende ----
    cableCrossover: {
      label: 'Cable crossover', view: 'front', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['cablesHigh'], technique: 'fly',
      frames: [{ aR: 100, fR: 108, tR: 8, sR: -4 }, { aR: 46, fR: -66, uaN: 0.6, faN: 0.9, tR: 8, sR: -4 }],
    },
    highToLowFly: {
      label: 'High-to-low fly', view: 'front', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['cablesHigh'], technique: 'fly',
      frames: [{ aR: 118, fR: 124, tR: 8, sR: -4 }, { aR: 24, fR: -44, uaN: 0.85, faN: 0.95, tR: 8, sR: -4 }],
    },
    lowToHighFly: {
      label: 'Low-to-high fly', view: 'front', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['cablesLow'], technique: 'fly',
      frames: [{ aR: 52, fR: 48, tR: 8, sR: -4 }, { aR: 96, fR: -112, uaN: 0.45, faN: 0.92, tR: 8, sR: -4 }],
    },
    dumbbellFly: {
      // Blick vom Fußende auf die Bank: der Rumpf ist stark verkürzt
      label: 'Dumbbell fly', view: 'front', duration: 2600, anchor: 'hip', at: [CX, G - 42], props: ['benchEnd', 'dumbbells'], technique: 'fly',
      frames: [
        { aR: 92, fR: 112, torsoScale: 0.12, tR: 64, sR: 0, thighScale: 0.55, shN: 0.92 },
        { aR: 168, fR: 196, torsoScale: 0.12, tR: 64, sR: 0, thighScale: 0.55, shN: 0.92 },
      ],
    },
    inclineDbFly: {
      label: 'Incline dumbbell fly', view: 'front', duration: 2600, anchor: 'hip', at: [CX, G - 42], props: ['benchEnd', 'dumbbells'], technique: 'fly',
      frames: [
        { aR: 90, fR: 108, torsoScale: 0.6, tR: 64, sR: 0, thighScale: 0.55, shN: 0.92 },
        { aR: 164, fR: 198, torsoScale: 0.6, tR: 64, sR: 0, thighScale: 0.55, shN: 0.92 },
      ],
    },
    // ---- Beine ----
    bulgarianSplitSquat: {
      label: 'Bulgarian split squat', duration: 2800, anchor: 'ankleN', at: [128, G - 3], props: ['benchLeft', 'dumbbells'],
      pins: { ankleF: [64, G - 44] },
      frames: [
        pose({ torso: 174, aN: 2, fN: 2, aF: -2, fF: -2, tN: 20, sN: 2, tF: -30, sF: -80, ftF: -80 }),
        pose({ torso: 164, aN: 2, fN: 2, aF: -2, fF: -2, tN: 84, sN: -6, tF: -4, sF: -120, ftF: -80 }),
      ],
    },
    walkingLunge: variant(M.lunge, { duration: 3600, frames: (() => {
      const [, low] = M.lunge.frames;
      const pass = pose({ aN: 2, fN: 2, aF: -2, fF: -2, tN: 4, sN: 0, tF: 34, sF: -50 });
      return [low, pass, swapSides(low), swapSides(pass)];
    })() }, 'lunge'),
    reverseLunge: {
      label: 'Reverse lunge', duration: 2800, anchor: 'ankleN', at: [CX + 16, G - 3], props: ['dumbbells'],
      pins: { ankleF: aboveFloor('F') },
      frames: [
        pose({ aN: 2, fN: 2, aF: -2, fF: -2 }),
        pose({ torso: 172, aN: 2, fN: 2, aF: -2, fF: -2, tN: 74, sN: -2, tF: -12, sF: -82, ftF: 10 }),
      ],
    },
    smithSplitSquat: variant(M.lunge, { props: ['smithRailBack', 'barbellBack'], frames: withPose(M.lunge, { aN: -60, fN: 165, aF: -56, fF: 162 }) }, 'lunge'),
    seatedCalfRaise: {
      label: 'Seated calf raise', duration: 1800, anchor: 'hip', at: [CX - 26, G - 37], props: ['seat', 'kneeWeight'],
      pins: { ankleN: toeDown(CX + 10), ankleF: toeDown(CX + 8) },
      frames: [
        { torso: 178, aN: 40, fN: 70, tN: 92, sN: 0, ftN: 90 },
        { torso: 178, aN: 40, fN: 74, tN: 104, sN: 0, ftN: 32 },
      ],
    },
    calfRaiseMachine: variant(M.calfRaise, { props: ['shoulderPads', 'calfStep'], frames: withPose(M.calfRaise, { aN: 60, fN: 160, aF: 56, fF: 158 }) }, 'calfRaise'),
    legPressCalf: variant(M.legPress, { frames: [
      { ...M.legPress.frames[1], ftN: 168, ftF: 168 }, { ...M.legPress.frames[1], ftN: 118, ftF: 118 },
    ] }, 'calfRaise'),
    singleLegCalfRaise: variant(M.calfRaise, { props: ['calfStep'], frames: withPose(M.calfRaise, { tF: 14, sF: -84 }) }, 'calfRaise'),
    hipThrustMachine: variant(M.hipThrust, { props: ['benchLow', 'padHip'] }, 'hipThrust'),
    singleLegHipThrust: variant(M.hipThrust, { props: ['benchLow'], frames: [
      { ...M.hipThrust.frames[0], tF: 112, sF: 104 }, { ...M.hipThrust.frames[1], tF: 92, sF: 92 },
    ] }, 'hipThrust'),
    singleLegBridge: variant(M.bridge, { frames: [
      { ...M.bridge.frames[0], tF: 126, sF: 122 }, { ...M.bridge.frames[1], tF: 122, sF: 120 },
    ] }, 'bridge'),
    singleLegExtension: variant(M.legExtension, { frames: withPose(M.legExtension, { tF: 86, sF: 4 }) }, 'legExtension'),
    lyingLegCurl: {
      label: 'Lying leg curl', duration: 2400, anchor: 'hip', at: [CX + 4, G - 44], props: ['benchProne'],
      frames: [
        { torso: 90, head: 94, aN: 40, fN: 100, tN: -90, sN: -88, ftN: -60 },
        { torso: 90, head: 94, aN: 40, fN: 100, tN: -90, sN: -200, ftN: -160 },
      ],
    },
    singleLegPress: variant(M.legPress, { frames: withPose(M.legPress, { tF: 118, sF: 2, ftF: 90 }) }, 'legPress'),
    cableAbduction: {
      label: 'Cable hip abduction', view: 'front', duration: 2400, anchor: 'ankleF', at: [CX - 8, G - 3], props: ['cableAnkle'],
      frames: [{ aR: 24, fR: -40, tR: -4, sR: -4, tL: 0, sL: 0 }, { lean: 5, aR: 24, fR: -40, tR: 36, sR: 36, tL: 0, sL: 0 }],
    },
    // ---- Rumpf ----
    sidePlank: {
      // Körper zur Seite gedreht: Unterarm zeigt zum Betrachter, der obere Arm nach oben
      label: 'Side plank', duration: 3400, anchor: 'elbowF', at: [150, G - 5], props: [],
      frames: [
        { torso: 104, head: 104, aN: 182, fN: 180, aF: 0, fF: 60, faF: 0.35, tN: -76, sN: -76, tF: -75, sF: -75, ftN: -76 },
        { torso: 100, head: 102, aN: 180, fN: 180, aF: 0, fF: 60, faF: 0.35, tN: -80, sN: -76, tF: -79, sF: -75, ftN: -76 },
      ],
    },
    declineSitup: {
      label: 'Decline sit-up', duration: 2800, anchor: 'hip', at: [118, G - 58], props: ['declineBench'],
      pins: { handN: headHand, handF: headHand },
      frames: [
        { torso: -72, head: -74, aN: 170, fN: 250, tN: 122, sN: 20, ftN: 80 },
        { torso: -164, head: -186, aN: 80, fN: 190, tN: 122, sN: 20, ftN: 80, bend: 6 },
      ],
    },
    bicycleCrunch: {
      label: 'Bicycle crunch', duration: 1800, anchor: 'hip', at: [CX + 2, G - 8], props: [],
      pins: { handN: headHand, handF: headHand },
      frames: (() => {
        const a: Pose = { torso: -114, head: -134, bend: 5, aN: 130, fN: 250, aF: 170, fF: 250, tN: 204, sN: 78, ftN: 100, tF: 104, sF: 102, ftF: 130 };
        return [a, swapSides(a)];
      })(),
    },
    vUp: {
      label: 'V-up', duration: 2400, anchor: 'hip', at: [CX, G - 8], props: [],
      frames: [
        { torso: -90, head: -91, aN: 269, fN: 269, tN: 91, sN: 91, ftN: 120 },
        { torso: -140, head: -146, aN: 118, fN: 118, tN: 136, sN: 136, ftN: 150, bend: 3 },
      ],
    },
    toesToBar: {
      label: 'Toes-to-bar', duration: 2800, anchor: 'handN', at: [CX - 8, 20], props: ['pullBar'],
      frames: [
        pose({ aN: 178, fN: 178, aF: 174, fF: 174, tN: 4, sN: 2, tF: 0, sF: -2 }),
        pose({ torso: 232, head: 216, aN: 172, fN: 176, aF: 168, fF: 172, tN: 206, sN: 210, tF: 204, sF: 208, ftN: 214, bend: 4 }),
      ],
    },
    captainChair: {
      label: "Captain's chair raise", duration: 2400, anchor: 'elbowN', at: [CX - 8, G - 100], props: ['captainChair'],
      frames: [
        { torso: 180, aN: 2, fN: 90, tN: 6, sN: 2, tF: 3, sF: 0 },
        { torso: 182, aN: 2, fN: 90, tN: 104, sN: 4, tF: 102, sF: 2 },
      ],
    },
    lyingLegRaise: {
      label: 'Lying leg raise', duration: 2800, anchor: 'hip', at: [CX, G - 8], props: [],
      frames: [
        { torso: -90, head: -91, aN: 88, fN: 88, tN: 95, sN: 95, ftN: 130 },
        { torso: -90, head: -91, aN: 88, fN: 88, tN: 176, sN: 178, ftN: 160 },
      ],
    },
    abCrunchMachine: {
      label: 'Ab crunch machine', duration: 2200, anchor: 'hip', at: seatAt, props: ['machineSeat'],
      frames: [
        { torso: 182, aN: 60, fN: 176, ...SEAT_LEGS },
        { torso: 140, head: 122, aN: 30, fN: 140, ...SEAT_LEGS, bend: 7 },
      ],
    },
    rotaryTorso: {
      label: 'Rotary torso', view: 'front', duration: 2400, anchor: 'hip', at: [CX, G - 46], props: ['frontSeat', 'torsoFrame'],
      pins: { handN: (s, p) => [CX + 9 + 17 * Math.cos(2 * Math.PI * p), s.shoulder[1] + 22], handF: (s, p) => [CX - 9 + 17 * Math.cos(2 * Math.PI * p), s.shoulder[1] + 22] },
      frames: [{ aR: 50, fR: -60, tR: 30, sR: -20, thighScale: 0.45 }],
    },
    landmineRotation: {
      label: 'Landmine rotation', view: 'front', duration: 2600, anchor: 'ground', at: GROUND_AT, props: ['landmineBase'],
      pins: Object.fromEntries((['handN', 'handF'] as const).map((h) => [h, ((_s, p) => {
        const a = Math.PI / 2 + 1.15 * Math.cos(2 * Math.PI * p); // Bogen von Hüfte zu Hüfte
        return [CX + 42 * Math.cos(a), G - 84 - 40 * Math.sin(a) + 16];
      }) as Pin])),
      frames: [
        { lean: 5, aR: 60, fR: 90, aL: 60, fL: -90, tR: 14, sR: 4 },
        { lean: -5, aR: 60, fR: -90, aL: 60, fL: 90, tR: 14, sR: 4 },
      ],
    },
    // ---- Dips, Beinbeuger ----
    assistedDip: variant(M.dip, { props: ['dipBars', 'kneePad'], frames: withPose(M.dip, { tN: 8, sN: -80, tF: 6, sF: -80, ftN: -80 }) }, 'dip'),
    weightedDip: variant(M.dip, { props: ['dipBars', 'plateHang'] }, 'dip'),
    benchDip: {
      label: 'Bench dip', duration: 2400, anchor: 'hip', at: [94, G - 46], props: ['benchDip'],
      pins: { handN: [80, G - 44], handF: [80, G - 44], ankleN: [152, G - 5], ankleF: [152, G - 5] }, pinSide: { handN: 1, handF: 1 },
      frames: [
        { torso: 180, aN: -10, fN: -20, tN: 70, sN: 40, ftN: 130, at: [91, G - 44] },
        { torso: 176, aN: -70, fN: 10, tN: 110, sN: 40, ftN: 130, at: [94, G - 20] },
      ],
    },
    gluteHamRaise: {
      label: 'Glute ham raise', duration: 3000, anchor: 'kneeN', at: [CX - 16, G - 66], props: ['ghdPad'],
      pins: { handN: chestHand, handF: chestHand },
      frames: [
        { torso: 176, aN: 60, fN: 180, tN: -4, sN: -90, tF: -5, sF: -90, ftN: 0 },
        { torso: 94, head: 98, aN: 30, fN: 100, tN: -86, sN: -90, tF: -87, sF: -90, ftN: 0 },
      ],
    },
    assistedNordic: variant(M.nordic, { props: ['anchorPad', 'bandAbove'] }, 'nordic'),
    // ---- Laufen, Sprünge, Ausdauer ----
    hillSprint: variant(M.sprint, { at: [CX, GROUND - 17], props: ['hill'] }, 'sprint'),
    resistedSprint: variant(M.sprint, { props: ['resist'], at: [CX + 14, GROUND], frames: withPose(M.sprint, { torso: 152 }) }, 'sprint'),
    dribble: variant(M.jog, { label: 'Dribbling', props: ['cones', 'ballDribble'], frames: withPose(M.jog, { torso: 166, head: 152 }) }),
    pass: variant(M.footballDrill, { props: ['ballPass'] }, 'footballDrill'),
    shot: variant(M.footballDrill, { label: 'Shot', duration: 1900, props: ['goal', 'ballShot'] }, 'footballDrill'),
    treadmillRun: variant(M.jog, { at: [CX, GROUND - 7], props: ['treadmill'] }, 'jog'),
    inclineWalk: {
      label: 'Incline walk', duration: 1300, anchor: 'lowest', at: [CX, GROUND - 11], props: ['treadmillIncline'],
      frames: (() => {
        const a = pose({ torso: 170, aN: -22, fN: 10, aF: 22, fF: 60, tN: 34, sN: 6, tF: -20, sF: -34, ftN: 104, ftF: 60 });
        const b = pose({ torso: 170, aN: 0, fN: 34, aF: 0, fF: 34, tN: 4, sN: -2, tF: 18, sF: -40, ftN: 100, ftF: 80 });
        return [a, b, swapSides(a), swapSides(b)];
      })(),
    },
    elliptical: {
      label: 'Elliptical', duration: 1300, anchor: 'hip', at: [CX - 16, G - 82], props: ['elliptical'],
      pins: Object.fromEntries(([['handN', 0], ['handF', 0.5], ['ankleN', 0.5], ['ankleF', 0]] as const).map(([n, off]) => [n, ((_s, p) => {
        const a = 2 * Math.PI * (p + off);
        return n.startsWith('hand') ? [CX + 24 + 13 * Math.cos(a), G - 106] : [CX - 12 + 22 * Math.cos(a), G - 24 - 7 * Math.sin(a)];
      }) as Pin])),
      frames: [{ torso: 176, aN: 40, fN: 90, tN: 60, sN: -20 }],
    },
    airBike: variant(M.cycling, { label: 'Air bike', pinSide: { handN: 1, handF: 1 }, frames: withPose(M.cycling, { aN: 20, fN: 110 }), pins: {
      ...M.cycling.pins,
      handN: (s, p) => add(s.hip, [54 + 8 * Math.cos(2 * Math.PI * p), -24]), handF: (s, p) => add(s.hip, [54 - 8 * Math.cos(2 * Math.PI * p), -24]),
    } }),
    stairClimber: {
      label: 'Stair climber', duration: 1800, anchor: 'hip', at: [CX - 6, G - 84], props: ['stairs'],
      pins: Object.fromEntries(([['ankleN', 0], ['ankleF', 0.5]] as const).map(([n, off]) => [n, ((_s, p) => {
        // vordere Stufe treten (sinkt mit), dann hinten anheben und wieder nach vorn setzen
        const q = (((p + off) % 1) + 1) % 1;
        const k = q < 0.6 ? q / 0.6 : 1 - (q - 0.6) / 0.4;
        return [CX + 26 - 26 * k, G - 37 + 20 * k - (q > 0.6 ? 12 * Math.sin((Math.PI * (q - 0.6)) / 0.4) : 0)];
      }) as Pin])),
      frames: [pose({ torso: 168, aN: 50, fN: 88, aF: 46, fF: 84, tN: 70, sN: -10, tF: 70, sF: -10 })],
    },
    pogo: {
      label: 'Pogo jumps', duration: 640, anchor: 'ground', at: GROUND_AT, props: [],
      frames: [
        pose({ aN: 10, fN: 60, aF: 6, fF: 56, tN: 8, sN: -8, tF: 4, sF: -8, ftN: 70 }),
        pose({ aN: 20, fN: 70, aF: 16, fF: 66, tN: 2, sN: 0, tF: -2, sF: 0, ftN: 70, at: [CX, G - 17] }),
      ],
    },
    jumpSquat: variant(M.jump, { label: 'Jump squat', frames: [
      pose({ aN: 40, fN: 150, aF: 36, fF: 148 }),
      pose({ torso: 144, aN: 50, fN: 160, aF: 46, fF: 158, tN: 84, sN: -26, tF: 80, sF: -26 }),
      pose({ aN: 40, fN: 150, aF: 36, fF: 148, tN: 2, sN: -2, tF: -2, sF: -2, ftN: 30, at: [CX, G - 22] }),
      pose({ torso: 152, aN: 46, fN: 156, aF: 42, fF: 154, tN: 60, sN: -20, tF: 56, sF: -20 }),
    ] }),
    trapBarJump: variant(M.jump, { props: ['barbell'], frames: [
      pose({ aN: 2, fN: 2, aF: -2, fF: -2 }),
      pose({ torso: 142, aN: 2, fN: 2, aF: -2, fF: -2, tN: 66, sN: -22, tF: 62, sF: -22 }),
      pose({ aN: 2, fN: 2, aF: -2, fF: -2, tN: 2, sN: -2, tF: -2, sF: -2, ftN: 30, at: [CX, G - 18] }),
      pose({ torso: 154, aN: 2, fN: 2, aF: -2, fF: -2, tN: 48, sN: -18, tF: 44, sF: -18 }),
    ] }, 'jumpSquat'),
    depthJump: {
      label: 'Depth jump', duration: 3000, anchor: 'ground', at: [40, G - 36], props: ['boxLeft'], snap: true,
      frames: [
        pose({ at: [40, G - 36] }),
        pose({ torso: 172, aN: 20, fN: 40, aF: 16, fF: 36, tN: 34, sN: 4, tF: -4, sF: -14, at: [66, G - 32] }),
        pose({ torso: 150, aN: -50, fN: -30, aF: -54, fF: -34, tN: 56, sN: -20, tF: 52, sF: -20, at: [112, G] }),
        pose({ aN: 150, fN: 160, aF: 146, fF: 156, tN: 2, sN: -2, tF: -2, sF: -2, ftN: 30, at: [120, G - 16] }),
        pose({ torso: 152, aN: 40, fN: 70, aF: 36, fF: 66, tN: 56, sN: -20, tF: 52, sF: -20, at: [128, G] }),
        pose({ at: [128, G] }),
      ],
    },
    hurdleHop: {
      label: 'Hurdle hops', duration: 2200, anchor: 'ground', at: [40, GROUND], props: ['hurdles'], snap: true,
      frames: (() => {
        const land = (x: number) => pose({ torso: 158, aN: -40, fN: -10, aF: -44, fF: -14, tN: 48, sN: -20, tF: 44, sF: -20, at: [x, G] });
        const over = (x: number) => pose({ torso: 164, aN: 80, fN: 120, aF: 76, fF: 116, tN: 88, sN: -8, tF: 84, sF: -8, at: [x, G - 32] });
        return [land(40), over(76), land(110), over(146), land(180), pose({ at: [180, G] })];
      })(),
    },
    jumpingJack: {
      label: 'Jumping jack', view: 'front', duration: 1100, anchor: 'ground', at: GROUND_AT, props: [],
      frames: [
        { aR: 8, fR: 6, tR: 0, sR: 0 },
        { aR: 90, fR: 92, tR: 14, sR: 12, at: [CX, G - 9] },
        { aR: 156, fR: 176, tR: 28, sR: 26 },
        { aR: 90, fR: 92, tR: 14, sR: 12, at: [CX, G - 9] },
      ],
    },
    // ---- Kraft-Ausdauer, Würfe ----
    wallThrow: variant(M.wallBall, { props: ['wall', 'ballThrow'] }, 'wallBall'),
    ballSlam: {
      label: 'Ball slam', duration: 1900, anchor: 'ground', at: [CX - 14, GROUND], props: ['ball'],
      frames: [
        pose({ torso: 184, aN: 160, fN: 176, aF: 156, fF: 172, ftN: 55 }),
        pose({ torso: 124, head: 112, aN: 22, fN: 16, aF: 18, fF: 12, tN: 74, sN: -26, tF: 70, sF: -26, bend: 4 }),
        pose({ torso: 128, head: 116, aN: 24, fN: 18, aF: 20, fF: 14, tN: 76, sN: -26, tF: 72, sF: -26, bend: 3 }),
      ],
    },
    rotationalThrow: {
      label: 'Rotational throw', view: 'front', duration: 2200, anchor: 'ground', at: [CX - 16, GROUND], props: ['wall', 'ballSide'],
      pins: Object.fromEntries((['handN', 'handF'] as const).map((h) => [h, ((_s, p) => [CX - 50 + 62 * wave(p), G - 80 - 12 * wave(p)]) as Pin])),
      frames: [
        { lean: 7, aR: 40, fR: -80, aL: 40, fL: 60, tR: 16, sR: 8, tL: 26, sL: 0 },
        { lean: -6, aR: 60, fR: 60, aL: 40, fL: -80, tR: 26, sR: 0, tL: 16, sL: 20 },
      ],
    },
    kbSnatch: {
      label: 'Kettlebell snatch', duration: 2400, anchor: 'ground', at: GROUND_AT, props: ['kbHandN'],
      frames: [
        pose({ torso: 114, aN: -16, fN: -18, aF: -40, fF: -30, tN: 34, sN: -16, tF: 30, sF: -16 }),
        pose({ torso: 180, aN: 74, fN: 100, aF: 10, fF: 16 }),
        pose({ aN: 178, fN: 180, aF: 10, fF: 16 }),
        pose({ aN: 178, fN: 180, aF: 10, fF: 16 }),
        pose({ torso: 172, aN: 60, fN: 66, aF: 0, fF: 6, tN: 10, sN: -4, tF: 6, sF: -4 }),
      ],
    },
    kbCleanPress: {
      label: 'Kettlebell clean & press', duration: 3400, anchor: 'ground', at: GROUND_AT, props: ['kbHandN'],
      frames: [
        pose({ torso: 116, aN: -14, fN: -14, aF: -40, fF: -30, tN: 34, sN: -16, tF: 30, sF: -16 }),
        pose({ aN: 20, fN: 160, aF: 10, fF: 16 }),
        pose({ aN: 20, fN: 160, aF: 10, fF: 16 }),
        pose({ aN: 178, fN: 180, aF: 10, fF: 16 }),
        pose({ aN: 20, fN: 160, aF: 10, fF: 16 }),
      ],
    },
    hangClean: variant(M.clean, { label: 'Hang clean', frames: [pose({ aN: 2, fN: 2, aF: -2, fF: -2 }), ...M.clean.frames.slice(1)] }),
    declinePushup: {
      label: 'Decline push-up', duration: 2300, anchor: 'toeN', at: [42, G - 39], props: ['boxLeft'],
      pins: { handN: [156, G - 3], handF: [154, G - 3] },
      frames: [
        { torso: 90, head: 92, aN: -5, fN: 5, tN: -90, sN: -90, ftN: -5 },
        { torso: 77, head: 80, aN: -60, fN: 20, tN: -103, sN: -103, ftN: -12 },
      ],
    },
    diamondPushup: variant(M.pushup, { label: 'Diamond push-up', pins: { handN: [143, G - 3], handF: [143, G - 3] } }),
  };
}

