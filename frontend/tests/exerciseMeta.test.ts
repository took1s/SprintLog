import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { EQUIPMENT, EXERCISE_META, FAMILIES, FAMILY_KEYS, MUSCLES, isHomeFriendly, metaFor } from '../src/lib/exerciseMeta';
import { BODYWEIGHT_EXERCISES } from '../src/lib/bodyweight';

const context = readFileSync(new URL('../../SprintLog.Api/Data/AppDbContext.cs', import.meta.url), 'utf8');
const seeds = [...context.matchAll(/Ex\((\d+), "([^"]+)", "([^"]+)", "([^"]+)"/g)].map((m) => ({ id: Number(m[1]), name: m[2], muscleGroup: m[4] }));
const id = (name: string) => seeds.find((s) => s.name === name)!;

describe('exercise meta', () => {
  test('every catalogue exercise is classified exactly once', () => {
    const listed = FAMILY_KEYS.flatMap((k) => FAMILIES[k].items.split(', ').map((x) => Number(x.split(' ')[0])));
    expect(listed.length).toBe(new Set(listed).size);
    expect([...listed].sort((a, b) => a - b)).toEqual(seeds.map((s) => s.id).sort((a, b) => a - b));
  });

  test('only known equipment and muscles, no muscle is main and secondary at once', () => {
    const wrong: string[] = [];
    for (const [key, m] of EXERCISE_META) {
      if (!EQUIPMENT.includes(m.equipment)) wrong.push(`${key} ${m.equipment}`);
      for (const x of [...m.primary, ...m.secondary]) if (!MUSCLES.includes(x)) wrong.push(`${key} ${x}`);
      if (!m.primary.length || m.primary.some((x) => m.secondary.includes(x))) wrong.push(`${key} primary`);
    }
    expect(wrong).toEqual([]);
  });

  test('equipment agrees with the exercise name and with the bodyweight list', () => {
    const wrong = seeds.filter(({ id: key, name }) => {
      const eq = EXERCISE_META.get(key)!.equipment;
      const heavy = ['dumbbell', 'kettlebell', 'barbell', 'cable', 'machine', 'cardio'].includes(eq);
      if (/barbell|\bez-bar|trap bar/i.test(name) && eq !== 'barbell') return true;
      if (/dumbbell/i.test(name) && eq !== 'dumbbell') return true;
      if (/kettlebell/i.test(name) && eq !== 'kettlebell') return true;
      if (/\bcable/i.test(name) && eq !== 'cable') return true;
      if (/machine|smith|hammer strength/i.test(name) && !['machine', 'cardio'].includes(eq)) return true;
      return BODYWEIGHT_EXERCISES.has(key) && heavy && eq !== 'machine';
    }).map((s) => s.name);
    expect(wrong).toEqual([]);
  });

  test('home filter: floor and wall exercises stay, gym equipment goes', () => {
    for (const name of ['Push-ups', 'Plank', 'Wall Sit', 'Bulgarian Split Squats', 'Sit-up']) expect(isHomeFriendly(id(name)), name).toBe(true);
    for (const name of ['Bench Press', 'Pull-ups', 'Lat Pulldown', 'Goblet Squat', 'Treadmill', 'Running / Sprints']) expect(isHomeFriendly(id(name)), name).toBe(false);
    expect(seeds.filter(isHomeFriendly).length).toBeGreaterThan(80);
  });

  test('custom exercises: equipment only from a clear name, otherwise they stay visible at home', () => {
    const custom = (name: string, muscleGroup = 'Chest') => ({ id: 1001, name, muscleGroup, isCustom: true });
    expect(metaFor(custom('Жим гантелей на полу'))).toMatchObject({ equipment: 'dumbbell', primary: ['chest'], family: null });
    expect(isHomeFriendly(custom('Mein Kabelzug-Rudern'))).toBe(false);
    expect(isHomeFriendly(custom('Morgenroutine'))).toBe(true);
    // Eine eigene Übung mit zufällig bekannter Nummer bekommt nie fremde Daten
    expect(metaFor({ id: 1, name: 'Yoga', muscleGroup: 'Core', isCustom: true }).equipment).toBeNull();
  });
});
