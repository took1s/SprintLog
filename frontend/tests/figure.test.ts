import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTIONS, TECHNIQUE, EXERCISE_MOTION, motionFor, techniqueFor, renderFigureSvg, buildSkeleton, VIEW } from '../src/lib/figure';

const seedIds = [...readFileSync(new URL('../../SprintLog.Api/Data/AppDbContext.cs', import.meta.url), 'utf8')
  .matchAll(/Ex\((\d+), "/g)].map((m) => Number(m[1]));

test('every seeded exercise has an entry in the motion map', () => {
  assert.equal(seedIds.length, 327);
  for (const id of seedIds) assert.ok(id in EXERCISE_MOTION, `exercise ${id} missing in EXERCISE_MOTION`);
});

test('every mapped motion exists and has technique cues', () => {
  for (const [id, key] of Object.entries(EXERCISE_MOTION)) {
    if (key === null) continue;
    assert.ok(MOTIONS[key], `exercise ${id}: motion "${key}" not defined`);
  }
  for (const [name, m] of Object.entries(MOTIONS)) {
    const key = m.technique ?? name;
    assert.ok(TECHNIQUE[key]?.cues?.length >= 3, `motion "${key}" needs at least 3 cues`);
    assert.ok(TECHNIQUE[key]?.muscles?.length >= 1, `motion "${key}" needs muscles`);
  }
});

test('every seeded exercise gets at least technique cues', () => {
  for (const id of seedIds) {
    const { technique } = techniqueFor({ id, isCustom: false });
    assert.ok(technique, `exercise ${id} has no technique`);
  }
});

/** Alle Bewegungen durchrechnen dauert allein 1-2 s, auf einem ausgelasteten Rechner aber länger als die üblichen 5 s. */
const SLOW = 30_000;

test('all motions render valid SVG without NaN and stay inside the scene', () => {
  for (const key of Object.keys(MOTIONS)) {
    for (const phase of [0, 0.13, 0.25, 0.5, 0.77, 0.99]) {
      const svg = renderFigureSvg(key, phase);
      assert.ok(svg.startsWith('<svg'), key);
      assert.ok(!svg.includes('NaN') && !svg.includes('undefined'), `${key}@${phase} contains NaN/undefined`);
      const s = buildSkeleton(MOTIONS[key], phase);
      for (const [name, [x, y]] of Object.entries(s)) {
        assert.ok(x > -5 && x < VIEW.W + 5, `${key}@${phase}: ${name}.x=${x.toFixed(1)} outside`);
        assert.ok(y > -5 && y < VIEW.H, `${key}@${phase}: ${name}.y=${y.toFixed(1)} outside`);
      }
    }
  }
}, SLOW);

test('feet stay on the ground for ground-anchored motions', () => {
  for (const [key, m] of Object.entries(MOTIONS)) {
    if (m.anchor !== 'ground' || m.frames.some((f) => f.at)) continue;
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const s = buildSkeleton(m, phase);
      const lowest = Math.max(s.ankleN[1], s.ankleF[1], s.toeN[1], s.toeF[1]);
      assert.ok(Math.abs(lowest - (VIEW.GROUND - 3)) < 0.5, `${key}@${phase}: feet at ${lowest}`);
    }
  }
});

test('custom exercises are recognised by name', () => {
  const cases = {
    'Sled Push': 'sledPush', 'Couch Stretch': 'couchStretch', 'Spanish Squat (band)': 'spanishSquat', 'Reverse Nordic Curl': 'reverseNordic', 'Hüftbeuger dehnen': 'hipFlexorStretch', 'Wrist Roller': 'wristRoller', 'Kettlebell Goblet Squat': 'gobletSquat', 'Bulgarian split squat': 'bulgarianSplitSquat',
    'Incline Smith Press': 'inclineBench', 'Kreuzheben': 'deadlift', '40m Sprint': 'sprint',
    'Hammer Curls': 'curl', 'Seated Cable Row': 'cableRow', 'Hollow Hold Plank': 'hollow',
    'Copenhagen Plank': 'copenhagen', 'KB Swing': 'kbSwing', 'Hang Clean': 'hangClean', 'Pallof Press (Band)': 'pallof',
  'Australian Pull-up': 'invertedRow', 'Box Step-Up': 'stepUp', 'Cossack Squat': 'cossackSquat', 'Skater Jumps': 'lateralBound',
  'Easy Jog': 'jog', 'Single-Leg RDL (DB)': 'slRdl', 'Dead Bug': 'deadBug', 'Air Squat': 'airSquat',
  'Sit-ups': 'sitUp', 'Отжимания с колен': 'kneePushup', 'Knee Raise (hanging)': 'legRaise', 'Обратная планка': 'reversePlank',
  'Side Plank': 'sidePlank', 'Боковая планка': 'sidePlank', 'Seitstütz': 'sidePlank', 'Bicycle Crunch': 'bicycleCrunch', 'Exercise Bicycle': 'cycling', 'Hampelmann': 'jumpingJack',
  'Болгарские приседания': 'bulgarianSplitSquat', 'Glute Kickback': 'kickback', 'Decline Push-Up': 'declinePushup', 'Decline Bench Press': 'declineBench', 'Knee Raise': 'legRaise',
};
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(motionFor({ id: 1000, name, isCustom: true, trackingType: 'WeightReps' as const }), expected, name);
  }
  assert.equal(motionFor({ id: 1001, name: 'Sled Sprint Drag', isCustom: true, trackingType: 'DistanceTime' as const }), 'sprint');
});

// ---------- Anzeigefehler, die auf dem Kontaktbogen aufgefallen sind (frontend/dev/figure-sheet.mjs) ----------

const at = (key: string, phase: number) => buildSkeleton(MOTIONS[key], phase);
const PHASES = Array.from({ length: 24 }, (_, i) => i / 24);

test('every motion really moves', () => {
  const still: string[] = [];
  for (const key of Object.keys(MOTIONS)) {
    const a = at(key, 0);
    const moved = Math.max(...PHASES.flatMap((p) => Object.entries(at(key, p)).map(([n, [x, y]]) => Math.hypot(x - a[n][0], y - a[n][1]))));
    if (moved < 1.3) still.push(`${key} (max ${moved.toFixed(1)} px)`);
  }
  assert.deepEqual(still, []);
  assert.ok(at('calfRaise', 0).ankleN[1] - at('calfRaise', 0.5).ankleN[1] > 4, 'calf raise: heels must rise');
  assert.ok(at('shrug', 0).shoulder[1] - at('shrug', 0.5).shoulder[1] > 5, 'shrug: shoulders must rise');
});

test('motions do not jerk between frames', () => {
  const jerks = new Map<string, string>();
  const STEPS = 120;
  const compare = (key: string, a: Record<string, number[]>, b: Record<string, number[]>, limit: number, phase: number) => {
    for (const n in a) {
      const d = Math.hypot(a[n][0] - b[n][0], a[n][1] - b[n][1]);
      if (d > limit && !jerks.has(`${key}.${n}`)) jerks.set(`${key}.${n}`, `${key}.${n}: ${d.toFixed(1)} px at ${phase.toFixed(3)}`);
    }
  };
  for (const [key, m] of Object.entries(MOTIONS)) {
    // Sprünge entstehen an den Grenzen der Keyframes ...
    m.frames.forEach((_, i) => {
      const p = i / m.frames.length;
      if (!(m.snap && i === 0)) compare(key, at(key, p - 1e-4), at(key, p + 1e-4), 0.6, p);
    });
    // ... umklappende Ellbogen und Knie dazwischen
    let last = at(key, 0);
    for (let i = 1; i < STEPS; i++) {
      const next = at(key, i / STEPS);
      compare(key, last, next, 20, i / STEPS);
      last = next;
    }
  }
  assert.deepEqual([...jerks.values()], []);
}, SLOW);

test('nothing sinks into the floor', () => {
  const sunk = new Map<string, string>();
  for (const key of Object.keys(MOTIONS)) {
    for (const phase of PHASES) {
      for (const [n, [, y]] of Object.entries(at(key, phase))) if (y > VIEW.GROUND + 1.5) sunk.set(`${key}.${n}`, `${key}.${n}: ${(y - VIEW.GROUND).toFixed(1)} px at ${phase.toFixed(2)}`);
    }
  }
  assert.deepEqual([...sunk.values()], []);
});

test('hands and feet that carry the body stay where they are', () => {
  const planted: Record<string, string[]> = { pushup: ['handN', 'toeN'], mountainClimber: ['handN'], invertedRow: ['handN', 'ankleN'], handstandPushup: ['handN'], pullup: ['handN'], dip: ['handN'] };
  for (const [key, points] of Object.entries(planted)) {
    for (const n of points) for (const phase of PHASES) {
      const [a, b] = [at(key, 0)[n], at(key, phase)[n]];
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5, `${key}: ${n} slides at ${phase.toFixed(2)}`);
    }
  }
});

test('the figure does what the guide text says', () => {
  const worst = (key: string, f: (s: ReturnType<typeof at>) => number) => Math.max(...PHASES.map((p) => f(at(key, p))));
  // Butterfly, Face Pull: Hände und Ellbogen bleiben auf Schulterhöhe, statt nach unten zu klappen
  assert.ok(worst('fly', (s) => s.handN[1] - s.shoulder[1]) < 8, 'fly: hands drop');
  assert.ok(worst('facePull', (s) => s.elbowN[1] - s.shoulder[1]) < 4, 'face pull: elbows drop');
  assert.ok(at('facePull', 0.5).handN[1] < at('facePull', 0.5).shoulder[1] - 10, 'face pull: hands end at the face');
  // Rumänisches Kreuzheben: Stange bleibt nah am Bein (waagerechter Abstand auf Höhe der Hand)
  const legX = (s: ReturnType<typeof at>) => {
    const [a, b] = s.handN[1] < s.kneeN[1] ? [s.hip, s.kneeN] : [s.kneeN, s.ankleN];
    return a[0] + ((b[0] - a[0]) * (s.handN[1] - a[1])) / (b[1] - a[1]);
  };
  assert.ok(worst('rdl', (s) => Math.abs(s.handN[0] - legX(s))) < 20, 'rdl: bar drifts away from the legs');
  // Kabelrudern: Oberkörper schaukelt nicht
  const lean = PHASES.map((p) => at('cableRow', p)).map((s) => s.shoulder[0] - s.hip[0]);
  assert.ok(Math.max(...lean) - Math.min(...lean) < 10, 'cable row: torso rocks');
  // Trizepsdrücken: Unterarme starten nur knapp über Ellbogenhöhe
  assert.ok(worst('pushdown', (s) => s.elbowN[1] - s.handN[1]) < 12, 'pushdown: starts too high');
  // Wadenheben: Fersen sinken unter die Stufenkante. Kurzhanteldrücken: im Sitzen
  assert.ok(at('calfRaise', 0).ankleN[1] > at('calfRaise', 0).toeN[1] + 3, 'calf raise: no stretch at the bottom');
  assert.ok(at('dbPress', 0).kneeN[1] - at('dbPress', 0).hip[1] < 8, 'dumbbell press: must be seated');
});
