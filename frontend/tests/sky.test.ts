import { strict as assert } from 'node:assert';
import { test } from 'vitest';
import { isLight, sunTimes } from '@/lib/sky';

test('Sonnenzeiten: kurzer Tag im Dezember, langer im Juni, Tag und Nacht gleich im März', () => {
  const dec = sunTimes(new Date(2026, 11, 25), false);
  const jun = sunTimes(new Date(2026, 5, 21), true);
  const mar = sunTimes(new Date(2026, 2, 20), false);
  assert.ok(dec.rise > 7.9 && dec.rise < 8.6 && dec.set > 15.9 && dec.set < 16.7, JSON.stringify(dec));
  assert.ok(jun.rise > 4.8 && jun.rise < 5.6 && jun.set > 21 && jun.set < 21.8, JSON.stringify(jun));
  assert.ok(Math.abs(mar.set - mar.rise - 12) < 0.4);
});

test('Auto: hell zwischen Morgen- und Abenddämmerung, sonst dunkel - im Winter kürzer als im Sommer', () => {
  const at = (m: number, h: number, min = 0) => isLight('auto', new Date(2026, m, 21, h, min));
  assert.deepEqual([at(11, 8), at(11, 12), at(11, 17), at(11, 2)], [false, true, false, false]);
  assert.deepEqual([at(5, 8), at(5, 19), at(5, 23)], [true, true, false]);
  // Genau ein Wechsel hell -> dunkel pro Tag, kein Flackern um Mitternacht
  for (const m of [2, 5, 8, 11]) {
    const day = Array.from({ length: 1440 }, (_, min) => isLight('auto', new Date(2026, m, 21, 0, min)));
    assert.equal(day.filter((v, i) => i > 0 && v !== day[i - 1]).length, 2);
    assert.ok(!day[0] && !day[1439]);
  }
});

test('feste Modi hängen nicht von der Tageszeit ab', () => {
  for (let h = 0; h < 24; h++) {
    const now = new Date(2026, 11, 25, h);
    assert.deepEqual((['day', 'night', 'red'] as const).map((m) => isLight(m, now)), [true, false, false]);
  }
});
