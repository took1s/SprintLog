import { strict as assert } from 'node:assert';
import { test } from 'vitest';
import { APPEARANCE_VERSION, DEFAULT_APPEARANCE, migrateAppearance, OTHER_THEMES, sanitizeAppearance, schemeOf, skyModeOf, THEMES, THEME_SWATCHES } from '@/lib/theme';

test('Himmel ist der Standard, alle sieben bisherigen Themes bleiben wählbar', () => {
  assert.equal(skyModeOf(DEFAULT_APPEARANCE), 'auto');
  assert.deepEqual([...OTHER_THEMES], ['matchday', 'pitch', 'clean', 'midnight', 'mono', 'striker', 'halloween']);
  for (const name of THEMES) assert.ok(THEME_SWATCHES[name], `Vorschau für ${name}`);
});

test('neue Nutzer bekommen den Himmel, ohne Hinweis', () => {
  assert.deepEqual(migrateAppearance(null, false), { value: { theme: 'sky', scheme: 'auto' }, offer: false });
});

test('wer die App schon benutzt, behält genau sein Theme und bekommt den neuen Look nur angeboten', () => {
  assert.deepEqual(migrateAppearance({ theme: 'matchday', scheme: 'dark', v: 2 }, true), { value: { theme: 'matchday', scheme: 'dark' }, offer: true });
  assert.deepEqual(migrateAppearance({ theme: 'midnight', scheme: 'light', v: 2 }, true), { value: { theme: 'midnight', scheme: 'light' }, offer: true });
  // Aus der Zeit vor Matchday: gespeichert oder nie gewählt - zu sehen war Pitch Night
  assert.deepEqual(migrateAppearance({ theme: 'pitch', scheme: 'dark' }, true), { value: { theme: 'pitch', scheme: 'dark' }, offer: true });
  assert.deepEqual(migrateAppearance(null, true), { value: { theme: 'pitch', scheme: 'auto' }, offer: true });
});

test('das Angebot kommt nur einmal', () => {
  assert.deepEqual(migrateAppearance({ theme: 'matchday', scheme: 'auto', v: APPEARANCE_VERSION }, true), { value: { theme: 'matchday', scheme: 'auto' }, offer: false });
});

test('unbekannte Werte fallen auf den Standard zurück', () => {
  assert.deepEqual(sanitizeAppearance({ theme: 'neon' as never, scheme: 'dim' as never }), { theme: 'sky', scheme: 'auto' });
});

test('Farbschema folgt dem Himmel: Auto nach Uhrzeit, Tag hell, Nacht und Roter Mond dunkel', () => {
  const noon = new Date(2026, 11, 25, 12);
  const evening = new Date(2026, 11, 25, 20);
  assert.equal(schemeOf({ theme: 'sky', scheme: 'auto' }, noon), 'light');
  assert.equal(schemeOf({ theme: 'sky', scheme: 'auto' }, evening), 'dark');
  assert.equal(schemeOf({ theme: 'sky', scheme: 'light' }, evening), 'light');
  assert.equal(schemeOf({ theme: 'sky', scheme: 'dark' }, noon), 'dark');
  assert.equal(schemeOf({ theme: 'redmoon', scheme: 'light' }, noon), 'dark');
  assert.equal(schemeOf({ theme: 'matchday', scheme: 'light' }, evening), 'light');
});
