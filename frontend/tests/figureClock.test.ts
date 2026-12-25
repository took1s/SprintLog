import { test } from 'vitest';
import assert from 'node:assert/strict';
import { advanceFigure, HOLD_MS, SLOW_FACTOR, type FigureClock } from '../src/lib/figureClock';
import { MOTIONS } from '../src/lib/figure';

/** Läuft eine Zeit lang und merkt sich, wie lange die Figur an welcher Phase stand. */
function run(key: string, slow: boolean, ms: number, dt = 16) {
  let c: FigureClock = { phase: 0, hold: 0 };
  const still = new Map<number, number>();
  for (let t = 0; t < ms; t += dt) {
    const next = advanceFigure(c, dt, MOTIONS[key], slow);
    if (next.phase === c.phase) still.set(c.phase, (still.get(c.phase) ?? 0) + dt);
    c = next;
  }
  return { still, phase: c.phase };
}

test('normal speed never stops and needs `duration` for one repetition', () => {
  const { still, phase } = run('bench', false, MOTIONS.bench.duration);
  assert.equal(still.size, 0);
  assert.ok(phase < 0.02 || phase > 0.98, String(phase));
});

test('slow mode stops exactly at both ends of the movement', () => {
  const cycle = MOTIONS.bench.duration * SLOW_FACTOR + 2 * HOLD_MS;
  const { still } = run('bench', true, cycle + 100);
  assert.deepEqual([...still.keys()].sort(), [0, 0.5]);
  for (const ms of still.values()) assert.ok(Math.abs(ms - HOLD_MS) < 40, String(ms));
});

test('cycles like running only get slower, there is no end to stop at', () => {
  const [key] = Object.entries(MOTIONS).find(([, m]) => m.frames.length > 2)!;
  assert.equal(run(key, true, 20_000).still.size, 0);
});

test('a long pause (tab in the background) does not make the figure jump', () => {
  const c = advanceFigure({ phase: 0.2, hold: 0 }, 60_000, MOTIONS.bench, false);
  assert.ok(c.phase - 0.2 < 0.06);
  assert.deepEqual(advanceFigure({ phase: 0.2, hold: 0 }, -5, MOTIONS.bench, false), { phase: 0.2, hold: 0 });
});
