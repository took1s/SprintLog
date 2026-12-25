import { afterEach, expect, test } from 'vitest';
import { setLocale } from '../src/i18n';
import { mdLighter, mdWhen } from '../src/lib/matchDayText';
import type { MdLabel } from '../src/lib/matchDay';

afterEach(() => setLocale('en'));

const LABELS: MdLabel[] = ['MD-4', 'MD-3', 'MD-2', 'MD-1', 'MD+1', 'MD+2'];

test('jede Phase steht in jeder Sprache in Worten da, nie als Kürzel', async () => {
  for (const locale of ['en', 'de', 'ru'] as const) {
    await setLocale(locale);
    const words = LABELS.map((l) => mdWhen(l));
    expect(new Set(words).size).toBe(LABELS.length);
    for (const w of words) expect(w).not.toMatch(/MD|^md\.|^$/);
  }
});

test('weniger Sätze: nur mit echter Kürzung, am Spieltag und ohne Spiel leer', async () => {
  await setLocale('de');
  expect(mdLighter('MD-2', 15)).toBe('Zwei Tage vor dem Spiel: 15 % weniger Sätze');
  expect(mdLighter('MD-3', 0)).toBe('');
  expect(mdLighter('MD', 40)).toBe('');
  expect(mdWhen(null)).toBe('');
});
