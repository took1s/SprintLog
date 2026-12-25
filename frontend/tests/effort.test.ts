// @vitest-environment happy-dom
// Einfache Worte statt RPE: gespeichert wird weiter RPE, nur Anzeige und Abfrage ändern sich.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAppStore } from '../src/stores/app';
import { effortOptions, effortScale, effortSentence, effortText, optionLabel, repsLeft, targetText } from '../src/lib/effort';

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('effort', () => {
  test('plain words ask for reps left, the value behind stays RPE', () => {
    effortScale.value = 'words';
    expect(effortOptions().map((r) => [r, optionLabel(r)])).toEqual([[6, '4+'], [7, '3'], [8, '2'], [9, '1'], [10, '0']]);
    expect(effortSentence(8)).toBe('Hard, but 2 more reps possible');
    expect([effortText(8), effortText(10), effortText(null), targetText(8)]).toEqual(['2 left', 'at the limit', '', 'leave 2 in the tank']);
  });

  test('half steps from older entries stay readable', () => {
    effortScale.value = 'words';
    expect([repsLeft(8.5), repsLeft(7.5), repsLeft(5)]).toEqual(['1-2', '2-3', '4+']);
  });

  test('terms can be switched on: RPE or RIR', () => {
    const app = useAppStore();
    expect(effortScale.value).toBe('words');
    app.settings.expertTerms = true;
    expect([effortText(8.5), targetText(8)]).toEqual(['@8.5', 'RPE 8']);
    app.settings.useRir = true;
    expect([effortText(8), optionLabel(8.5)]).toEqual(['RIR 2', '1.5']);
  });

  test('who used the app before keeps RPE, a fresh device starts with words', async () => {
    localStorage.setItem('sprintlog:settings', JSON.stringify({ sound: false }));
    const app = useAppStore();
    await app.init();
    expect([app.settings.expertTerms, app.settings.sound, effortScale.value]).toEqual([true, false, 'rpe']);
    localStorage.clear();
    setActivePinia(createPinia());
    const fresh = useAppStore();
    await fresh.init();
    expect([fresh.settings.expertTerms, effortScale.value]).toEqual([false, 'words']);
  });
});
