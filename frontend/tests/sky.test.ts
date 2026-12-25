import { strict as assert } from 'node:assert';
import { test } from 'vitest';
import { skyState, sunTimes, type Rgb, type SkyMode } from '@/lib/sky';

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** Schriftfarben wie in themes.css: --c-fg von sky hell / sky dunkel. */
const INK: Rgb = [10, 18, 38];
const WHITE: Rgb = [243, 247, 255];

test('Sonnenzeiten: kurzer Tag im Dezember, langer im Juni, Tag und Nacht gleich im März', () => {
  const dec = sunTimes(new Date(2026, 11, 25), false);
  const jun = sunTimes(new Date(2026, 5, 21), true);
  const mar = sunTimes(new Date(2026, 2, 20), false);
  assert.ok(dec.rise > 7.9 && dec.rise < 8.6 && dec.set > 15.9 && dec.set < 16.7, JSON.stringify(dec));
  assert.ok(jun.rise > 4.8 && jun.rise < 5.6 && jun.set > 21 && jun.set < 21.8, JSON.stringify(jun));
  assert.ok(Math.abs(mar.set - mar.rise - 12) < 0.4);
});

test('Text auf dem Himmel ist in jeder Minute lesbar (mind. 4.5:1), in jedem Modus und zu jeder Jahreszeit', () => {
  const bad: string[] = [];
  for (const mode of ['auto', 'day', 'night', 'red'] as SkyMode[]) {
    for (const [m, d] of [[2, 20], [5, 21], [8, 22], [11, 21]] as const) {
      for (let min = 0; min < 1440; min++) {
        const s = skyState(mode, new Date(2026, m, d, 0, min));
        for (const i of [0, 1] as const) {
          const c = contrast(s.colors[i], s.light ? INK : WHITE);
          if (c < 4.5) bad.push(`${mode} ${m + 1}/${d} ${Math.floor(min / 60)}:${min % 60} stop ${i} ${c.toFixed(2)}`);
        }
      }
    }
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

test('Auto: Sonne am Tag, Mond in der Nacht, Flutlicht nur abends', () => {
  const at = (h: number, min = 0) => skyState('auto', new Date(2026, 11, 25, h, min));
  assert.ok(at(12).light && at(12).sun.visible && at(12).sun.y > 0.9 && at(12).stars === 0 && at(12).lamps === 0);
  assert.ok(!at(19).light && at(19).moon.visible && at(19).lamps === 1 && at(19).stars === 1);
  assert.ok(!at(2).light && at(2).moon.visible && at(2).lamps === 0, 'nachts ist das Flutlicht aus');
  assert.equal(at(23, 30).lamps, 0);
  assert.equal(at(7).lamps, 0, 'morgens ist es aus');
});

test('feste Modi hängen nicht von der Tageszeit ab', () => {
  for (let h = 0; h < 24; h++) {
    const now = new Date(2026, 11, 25, h);
    assert.ok(skyState('day', now).light && skyState('day', now).sun.y > 0.5);
    for (const mode of ['night', 'red'] as const) assert.ok(!skyState(mode, now).light && skyState(mode, now).moon.y > 0.5);
  }
});
