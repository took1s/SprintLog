import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PAIRINGS, pairingsFor } from '../src/lib/pairings';
import { EXERCISE_META, isHomeFriendly, metaFor } from '../src/lib/exerciseMeta';
import type { Exercise } from '../src/types';

const context = readFileSync(new URL('../../SprintLog.Api/Data/AppDbContext.cs', import.meta.url), 'utf8');
const all = [...context.matchAll(/Ex\((\d+), "([^"]+)", "([^"]+)", "([^"]+)"/g)]
  .map((m) => ({ id: Number(m[1]), name: m[2], category: m[3], muscleGroup: m[4], trackingType: 'WeightReps' }) as Exercise);
const find = (name: string) => all.find((e) => e.name === name)!;
const names = (name: string, opts = {}) => pairingsFor(find(name), all, opts).map((p) => p.exercise.name);

describe('goes well with', () => {
  test('classic pairs: opposite muscles first, with the same equipment', () => {
    const pairs = pairingsFor(find('Bench Press'), all);
    expect(pairs[0]).toMatchObject({ exercise: { name: 'Barbell Row' }, reason: 'opposite' });
    expect(pairs).toHaveLength(3);
    expect(names('Dumbbell Bicep Curl')[0]).toBe('Overhead Tricep Extension');
  });

  test('never the exercise itself, its own family or the same exercise twice', () => {
    for (const e of all) {
      const pairs = pairingsFor(e, all);
      const families = pairs.map((p) => metaFor(p.exercise).family);
      expect(new Set(families).size, e.name).toBe(pairs.length);
      expect(families, e.name).not.toContain(metaFor(e).family);
    }
  });

  test('"opposite" is only said when the main muscles really differ', () => {
    const wrong: string[] = [];
    for (const e of all) for (const p of pairingsFor(e, all, { limit: 9 })) {
      const mine = metaFor(e).primary;
      if (p.reason === 'opposite' && metaFor(p.exercise).primary.some((m) => mine.includes(m))) wrong.push(`${e.name} - ${p.exercise.name}`);
    }
    expect(wrong).toEqual([]);
  });

  test('exercises without equipment only get suggestions without equipment', () => {
    for (const e of all.filter(isHomeFriendly)) for (const p of pairingsFor(e, all)) expect(isHomeFriendly(p.exercise), `${e.name} - ${p.exercise.name}`).toBe(true);
    expect(names('Push-ups').length).toBeGreaterThan(1);
    expect(pairingsFor(find('Running / Sprints'), all).every((p) => isHomeFriendly(p.exercise))).toBe(true);
  });

  test('skips what is already in the workout and prefers what the person has done before', () => {
    // Rudern ist schon drin -> gar kein Rudern mehr, auch keine Variante
    const rest = pairingsFor(find('Bench Press'), all, { exclude: new Set([find('Barbell Row').id]) });
    expect(rest.map((p) => metaFor(p.exercise).family)).toEqual(['pullup', 'rearDelt', 'tricepsExtension']);
    const used = (id: number) => (id === find('Seated Cable Row').id ? 5 : 0);
    expect(names('Bench Press', { used })[0]).toBe('Seated Cable Row');
  });

  test('very hard and rehab exercises are only suggested to people who already do them', () => {
    expect(names('Bodyweight Squat')).toContain('Sliding Leg Curl');
    const suggested = new Set(all.filter((e) => e.category === 'Gym').flatMap((e) => names(e.name)));
    for (const n of ['Askling Extender', 'Nordic Hamstring Curls', 'Dragon Flag', 'Muscle-ups']) expect(suggested.has(n), n).toBe(false);
    const nordic = find('Nordic Hamstring Curls').id;
    expect(names('Bodyweight Squat', { used: (id: number) => (id === nordic ? 3 : 0) })).toContain('Nordic Hamstring Curls');
    expect(names('Small-Sided Game')).toContain('Copenhagen Adduction');
  });

  test('strength exercises have suggestions; own exercises get none instead of a guess', () => {
    const covered = new Set(Object.keys(PAIRINGS));
    const without = all.filter((e) => covered.has(EXERCISE_META.get(e.id)!.family) && !pairingsFor(e, all).length).map((e) => e.name);
    expect(without).toEqual([]);
    expect(pairingsFor({ ...find('Bench Press'), id: 1000, isCustom: true }, all)).toEqual([]);
  });
});
