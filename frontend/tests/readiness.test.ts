// @vitest-environment happy-dom
// Bereitschaft: Schlafstunden zählen mit, Vergleich mit der eigenen Norm, Gründe, nicht angefasste Anfrage.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { assessReadiness, readinessScorer, sleepNeed } from '../src/lib/readiness';
import { addDays } from '../src/lib/routines';
import { coachToday, type CoachInput } from '../src/lib/coach';
import { localDay, type WellnessEntry } from '../src/lib/wellness';
import { useAppStore } from '../src/stores/app';
import WellnessCard from '../src/components/WellnessCard.vue';

const TODAY = '2026-12-25';
const entry = (offset: number, v: number | [number, number, number, number], today = TODAY): WellnessEntry => {
  const [sleep, energy, soreness, mood] = Array.isArray(v) ? v : [v, v, v, v];
  return { date: addDays(today, offset), sleep, energy, soreness, mood };
};
const past = (n: number, v: Parameters<typeof entry>[1]) => Array.from({ length: n }, (_, i) => entry(-i - 1, v));
const sleepPast = (n: number, hours: number) => Array.from({ length: n }, (_, i) => ({ day: addDays(TODAY, -n + i), hours }));

describe('Schlafstunden', () => {
  it('Bedarf: 8 h ohne Daten, sonst eigenes Mittel zwischen 7 und 9 h, heute zählt nicht mit', () => {
    expect(sleepNeed([], TODAY)).toBe(8);
    expect(sleepNeed(sleepPast(4, 7.2), TODAY)).toBe(8);
    expect(sleepNeed([...sleepPast(10, 7.5), { day: TODAY, hours: 3 }], TODAY)).toBe(7.5);
    expect(sleepNeed(sleepPast(10, 5), TODAY)).toBe(7);
    expect(sleepNeed(sleepPast(10, 11), TODAY)).toBe(9);
  });
  it('zu wenig Schlaf senkt den Wert und steht als Grund da; ohne Stunden zählt nur der Fragebogen', () => {
    expect(assessReadiness([entry(0, 5)], [], TODAY)).toMatchObject({ value: 100, level: 'good', reasons: [] });
    const short = assessReadiness([entry(0, 5)], [{ day: TODAY, hours: 5 }], TODAY)!;
    expect(short.value).toBe(85); // (4 x 100 + 25) / 5
    expect(short.level).toBe('ok'); // 3 h zu wenig: kein "hart trainieren"
    expect(short.reasons).toEqual([{ key: 'hours', hours: 5, need: 8 }]);
    expect(assessReadiness([entry(0, 5)], [{ day: TODAY, hours: 9 }], TODAY)!.value).toBe(100);
  });
  it('Stunden ohne Check-in ergeben keine Bereitschaft', () => {
    expect(assessReadiness([], [{ day: TODAY, hours: 8 }], TODAY)).toBeNull();
  });
});

describe('eigene Norm', () => {
  it('erst ab 7 Check-ins, vorher feste Grenzen', () => {
    expect(assessReadiness([entry(0, 2), ...past(6, 2)], [], TODAY)).toMatchObject({ value: 25, level: 'low', norm: null, normDays: 6 });
    expect(assessReadiness([entry(0, 2), ...past(7, 2)], [], TODAY)).toMatchObject({ norm: 25, normDays: 7 });
  });
  it('derselbe Wert: für die eine normal, für den anderen ein Einbruch', () => {
    const mid: [number, number, number, number] = [3, 3, 3, 2]; // 44 %
    expect(assessReadiness([entry(0, mid), ...past(10, mid)], [], TODAY)).toMatchObject({ value: 44, norm: 44, level: 'ok', reasons: [] });
    expect(assessReadiness([entry(0, mid), ...past(10, 5)], [], TODAY)).toMatchObject({ norm: 100, level: 'low', reasons: [{ key: 'fields', fields: ['sleep', 'energy', 'soreness', 'mood'], versus: 'norm' }] });
  });
  it('nennt nur, was unter dem Üblichen liegt', () => {
    expect(assessReadiness([entry(0, [4, 2, 4, 4]), ...past(8, 4)], [], TODAY)!.reasons).toEqual([{ key: 'fields', fields: ['energy'], versus: 'norm' }]);
    expect(assessReadiness([entry(0, [4, 2, 4, 4])], [], TODAY)!.reasons).toEqual([{ key: 'fields', fields: ['energy'], versus: 'scale' }]);
  });
  it('nicht angefasste alte Tage (alles 3) und Tage älter als 4 Wochen gehen nicht in die Norm ein', () => {
    const r = assessReadiness([entry(0, 4), ...past(10, 3), ...Array.from({ length: 10 }, (_, i) => entry(-29 - i, 5))], [], TODAY)!;
    expect([r.norm, r.normDays]).toEqual([null, 0]);
    // bewusst heute alles 3: zählt
    expect(assessReadiness([entry(0, 3)], [], TODAY)!.value).toBe(50);
  });
  it('Verlauf rechnet mit derselben Formel', () => {
    expect(readinessScorer([{ day: TODAY, hours: 5 }])(entry(0, 5))).toBe(85);
  });
});

it('Coach nutzt die Einstufung gegen die Norm, ohne sie die festen Grenzen', () => {
  const base: CoachInput = { now: new Date(2026, 11, 25), todayKind: 'training', tomorrowKind: null, loadZone: 'optimal', readiness: 40, recovery: [], daysSinceLast: 1, trainedToday: false, rehab: false, hasPlan: true, nextDay: 'A', nextDayRegions: [] };
  expect(coachToday(base).kind).toBe('light');
  expect(coachToday({ ...base, readinessLevel: 'ok' }).kind).toBe('train');
  expect(coachToday({ ...base, readiness: 58, readinessLevel: 'low' }).kind).toBe('light');
});

describe('Check-in-Karte', () => {
  let app: ReturnType<typeof useAppStore>;
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })));
    app = useAppStore();
    app.user = { userId: 7, username: 'tester' } as typeof app.user;
  });

  it('neue Anfrage ist leer und lässt sich erst mit vier Antworten speichern', async () => {
    const w = mount(WellnessCard);
    await w.get('[data-test=check-in]').trigger('click');
    expect(w.findAll('[data-wellness][aria-checked=true]')).toHaveLength(0);
    await app.saveCheckIn();
    expect(app.wellness).toHaveLength(0);
    for (const f of ['sleep-4', 'energy-4', 'soreness-4']) await w.get(`[data-wellness=${f}]`).trigger('click');
    expect(w.get('[data-test=check-in-save]').attributes('disabled')).toBeDefined();
    await w.get('[data-wellness=mood-4]').trigger('click');
    await w.get('[data-test=check-in-save]').trigger('click');
    expect(app.wellness).toMatchObject([{ date: localDay(), sleep: 4, mood: 4 }]);
    // Bearbeiten lädt die Antworten wieder
    app.openCheckIn();
    expect(app.checkIn).toMatchObject({ sleep: 4, energy: 4, soreness: 4, mood: 4 });
    w.unmount();
  });

  it('zeigt Norm und Gründe', () => {
    const today = localDay();
    app.wellness = [{ ...entry(0, [2, 4, 4, 4], today), sleepHours: 5 }, ...Array.from({ length: 8 }, (_, i) => entry(-i - 1, 5, today))];
    const w = mount(WellnessCard);
    const why = w.get('[data-test=readiness-why]').text();
    expect(why).toContain('Below your usual 100%.');
    expect(why).toContain('Slept 5:00, you need about 8:00.');
    expect(why).toContain('Lower than usual: sleep quality, energy, muscles, mood.');
    w.unmount();
  });
});
