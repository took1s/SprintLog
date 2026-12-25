// Schlaf: Uhr und Check-in zusammenführen, Mittel über 7/30 Tage und alles, Balken nach Nacht/Woche/Monat.
import { describe, expect, it } from 'vitest';
import { formatHours, sleepAverage, sleepNights, sleepSeries, type SleepNight } from '../src/lib/sleep';
import { addDays } from '../src/lib/routines';

const TODAY = '2026-12-25'; // Freitag
const night = (offset: number, hours: number): SleepNight => ({ day: addDays(TODAY, offset), hours });

describe('sleepNights', () => {
  it('Uhr und Check-in: übernommener Wert bleibt genau, geänderter gewinnt, leere Tage fehlen', () => {
    const daily = [{ day: '2026-12-23', sleepMinutes: 444 }, { day: '2026-12-24', sleepMinutes: 400 }, { day: '2026-12-25', sleepMinutes: null }, { day: '2026-12-20', sleepMinutes: 0 }];
    const checkIns = [{ date: '2026-12-25', sleepHours: 8 }, { date: '2026-12-24', sleepHours: 5 }, { date: '2026-12-23', sleepHours: 7.5 }, { date: '2026-12-22', sleepHours: null }, { date: '2026-12-21', sleepHours: 0 }];
    expect(sleepNights(daily, checkIns)).toEqual([{ day: '2026-12-23', hours: 7.4 }, { day: '2026-12-24', hours: 5 }, { day: '2026-12-25', hours: 8 }]);
  });
});

describe('sleepAverage', () => {
  const nights = [night(-200, 4), night(-30, 5), night(-29, 6), night(-7, 9), night(-6, 7), night(0, 8), night(1, 1)];
  it('Fenster zählen heute mit und die Zukunft nicht; fehlende Nächte sind keine 0', () => {
    expect(sleepAverage(nights, TODAY, 'week')).toEqual({ avg: 7.5, nights: 2 });
    expect(sleepAverage(nights, TODAY, 'month')).toEqual({ avg: 7.5, nights: 4 });
    expect(sleepAverage(nights, TODAY, 'all')).toEqual({ avg: 6.5, nights: 6 });
    expect(sleepAverage([], TODAY, 'all')).toEqual({ avg: null, nights: 0 });
  });
  it('Mitternacht: am nächsten Tag rückt das Fenster weiter', () => {
    expect(sleepAverage(nights, addDays(TODAY, 1), 'week').nights).toBe(2); // -6 fällt raus, +1 kommt dazu
  });
});

describe('sleepSeries', () => {
  it('Woche und Monat: ein Platz je Nacht, Lücken bleiben leer', () => {
    const week = sleepSeries([night(-6, 7), night(0, 8)], TODAY, 'week');
    expect(week.unit).toBe('day');
    expect(week.bars.map((b) => b.hours)).toEqual([7, null, null, null, null, null, 8]);
    expect(sleepSeries([], TODAY, 'month').bars).toHaveLength(30);
  });
  it('alles: Wochenmittel ab Montag, auch leere Wochen', () => {
    const s = sleepSeries([night(-15, 6), night(-14, 8), night(0, 7)], TODAY, 'all');
    expect(s.unit).toBe('week');
    expect(s.bars).toEqual([{ from: '2026-12-07', hours: 7, nights: 2 }, { from: '2026-12-14', hours: null, nights: 0 }, { from: '2026-12-21', hours: 7, nights: 1 }]);
  });
  it('ab einem halben Jahr Monatsmittel, über den Jahreswechsel', () => {
    const s = sleepSeries([night(-400, 6), night(0, 8)], TODAY, 'all');
    expect(s.unit).toBe('month');
    expect([s.bars[0]!.from, s.bars.at(-1)!.from, s.bars.length]).toEqual(['2025-11-01', '2026-12-01', 14]);
    expect(sleepSeries([], TODAY, 'all').bars).toEqual([]);
  });
});

it('Stunden als h:mm', () => { expect([7.4, 7.999, 0.5, 8].map(formatHours)).toEqual(['7:24', '8:00', '0:30', '8:00']); });
