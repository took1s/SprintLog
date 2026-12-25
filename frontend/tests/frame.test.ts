import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { THEMES, THEME_SWATCHES } from '@/lib/theme';

// Gemeinsamer Rahmen (Glasleisten, farbiger Kopfbereich, Blatt): die Töne stehen als Tokens in themes.css und werden hier
// so aufgelöst, wie der Browser es tut - spätere Regeln gewinnen, var() zeigt auf andere Tokens.
type Rgb = [number, number, number];
const css = readFileSync(new URL('../src/styles/themes.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({
  selectors: sel!.split(',').map((x) => x.trim()),
  tokens: [...body!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k!, v!.trim()] as const),
}));

function tokensOf(theme: string, scheme: 'light' | 'dark') {
  const found = new Map<string, { value: string; weight: number }>();
  for (const r of rules) {
    const weights = r.selectors.filter((s) => /^(:root|\[data-theme(='\w+')?\])?(\[data-scheme='\w+'\])?$/.test(s) && s !== ''
      && (!s.includes("data-theme='") || s.includes(`data-theme='${theme}'`)) && (!s.includes("data-scheme='") || s.includes(`data-scheme='${scheme}'`)))
      .map((s) => (s.match(/\[|:root/g) ?? []).length);
    if (!weights.length) continue;
    const weight = Math.max(...weights);
    for (const [k, value] of r.tokens) if (weight >= (found.get(k)?.weight ?? 0)) found.set(k, { value, weight });
  }
  return (name: string): Rgb => {
    let v = found.get(name)?.value;
    for (let ref = v?.match(/^var\((--[\w-]+)\)$/); ref; ref = v?.match(/^var\((--[\w-]+)\)$/)) v = found.get(ref[1]!)?.value;
    const rgb = v?.split(' ').map(Number) as Rgb | undefined;
    assert.ok(rgb?.length === 3 && rgb.every(Number.isFinite), `${theme} ${scheme} ${name}: ${v}`);
    return rgb;
  };
}
const luminance = (c: Rgb) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as Rgb; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const looks = THEMES.flatMap((theme) => (theme === 'redmoon' ? ['dark'] as const : ['light', 'dark'] as const).map((scheme) => ({ theme, scheme, token: tokensOf(theme, scheme) })));

test('Rahmen: Text ist auf Kopfbereich, Blatt und Leisten in jedem Theme lesbar (mind. 4.5:1)', () => {
  const bad: string[] = [];
  for (const { theme, scheme, token } of looks) {
    for (const ground of ['--c-top', '--c-bg', '--c-sheet', '--c-glass']) {
      for (const text of ['--c-fg', '--c-fg-2', '--c-muted', '--c-accent-text']) {
        const c = contrast(token(text), token(ground));
        if (c < 4.5) bad.push(`${theme} ${scheme}: ${text} auf ${ground} ${c.toFixed(2)}`);
      }
    }
    const button = contrast(token('--c-on-accent'), token('--c-accent'));
    if (button < 4.5) bad.push(`${theme} ${scheme}: Knopf ${button.toFixed(2)}`);
    if (scheme === 'light' && contrast([255, 255, 255], token('--c-status')) < 4.5) bad.push(`${theme}: weiße Uhrzeit`);
  }
  assert.deepEqual(bad, []);
});

test('ein Ton pro Modus: Knopf und "heute" haben dieselbe Farbe', () => {
  for (const { theme, scheme, token } of looks.filter((l) => l.theme === 'sky' || l.theme === 'redmoon')) {
    assert.deepEqual(token('--c-today'), token('--c-accent'), `${theme} ${scheme}`);
  }
});

test('Vorschau in den Einstellungen zeigt die echten Farben', () => {
  const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  for (const { theme, scheme, token } of looks) {
    assert.deepEqual(THEME_SWATCHES[theme][scheme], [token('--c-bg'), token('--c-surface'), token('--c-accent')].map(hex), `${theme} ${scheme}`);
  }
});
