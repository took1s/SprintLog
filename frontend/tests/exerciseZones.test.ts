import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ZONES, groupByZone, zonesOf } from '../src/lib/exerciseZones';
import type { Exercise } from '../src/types';

const context = readFileSync(new URL('../../SprintLog.Api/Data/AppDbContext.cs', import.meta.url), 'utf8');
const all = [...context.matchAll(/Ex\((\d+), "([^"]+)", "([^"]+)", "([^"]+)"/g)]
  .map((m) => ({ id: Number(m[1]), name: m[2], category: m[3], muscleGroup: m[4], trackingType: 'WeightReps' }) as Exercise);
const own = (id: number, name: string, muscleGroup: string | null): Exercise => ({ id, name, category: 'Gym', muscleGroup, trackingType: 'WeightReps', isCustom: true });
const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name);
const names = (groups: ReturnType<typeof groupByZone>) => groups.flatMap((g) => g.families.flatMap((f) => f.items.map((e) => e.name)));
const find = (name: string) => all.find((e) => e.name === name)!;

describe('zone -> family -> variant', () => {
  test('without a zone every exercise is listed exactly once', () => {
    const listed = names(groupByZone(all, [], byName));
    expect(listed.length).toBe(all.length);
    expect(new Set(listed).size).toBe(all.length);
  });

  test('every exercise has a zone and every zone has something to choose', () => {
    expect(all.filter((e) => !zonesOf(e).length).map((e) => e.name)).toEqual([]);
    for (const z of ZONES) expect(names(groupByZone(all, [z], byName)).length, z).toBeGreaterThan(4);
  });

  test('typical exercises are where people look for them', () => {
    const expected: Record<string, string[]> = {
      'Bench Press': ['chest'], Dips: ['chest', 'arms'], 'Close-Grip Bench Press': ['arms'], 'Pull-ups': ['back'], 'Barbell Squat': ['legs', 'glutes'],
      'Hanging Leg Raises': ['core'], 'Barbell Hip Thrust': ['glutes'], 'Face Pulls': ['shoulders'], 'Box Jumps': ['power'], Treadmill: ['cardio'],
      'Running / Sprints': ['field'], 'Hip Flexor Stretch': ['mobility'],
    };
    for (const [name, zones] of Object.entries(expected)) expect(zonesOf(find(name)), name).toEqual(zones);
  });

  test('several zones: grouped in a fixed order, an exercise that fits both appears once', () => {
    const groups = groupByZone(all, ['arms', 'chest'], byName);
    expect(groups.map((g) => g.zone)).toEqual(['chest', 'arms']);
    expect(names(groups).filter((n) => n === 'Dips')).toHaveLength(1);
    expect(groups[0].families[0]).toMatchObject({ key: 'flatPress' });
    expect(groups[0].families[0].items[0].name).toBe('Bench Press');
  });

  test('own exercises come first; without a recognisable zone they are never hidden', () => {
    const list = [...all, own(1000, 'Meine Brustübung', 'Chest'), own(1001, 'Irgendwas', null)];
    expect(groupByZone(list, ['chest'], byName)[0]).toMatchObject({ zone: null, families: [{ key: 'own', items: [{ id: 1001 }, { id: 1000 }] }] });
    expect(groupByZone(list, ['legs'], byName)[0].families[0].items.map((e) => e.id)).toEqual([1001]);
  });
});
