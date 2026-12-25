import { expect, test } from 'vitest';
import { pictureFor } from '@/lib/picture';

const gym = (muscleGroup: string | null, sets = 3) => ({ category: 'Gym', muscleGroup, sets });

test('Bild nach dem Schwerpunkt der Einheit', () => {
  expect(pictureFor([gym('Chest', 4), gym('Shoulders', 3), gym('Core', 3)])).toBe('press');
  expect(pictureFor([gym('Back', 4), gym('Arms', 3), gym('Core')])).toBe('pull');
  expect(pictureFor([gym('Legs'), gym('Back/Legs'), gym('Chest')])).toBe('legs');
  expect(pictureFor([gym('Core')])).toBe('core');
  expect(pictureFor([{ category: 'Football', muscleGroup: 'Cardio', sets: 6 }, gym('Legs', 3)])).toBe('field');
});

test('allgemeines Bild: bunt gemischt, Gleichstand, unbekannt oder leer', () => {
  expect(pictureFor([gym('Chest'), gym('Back'), gym('Legs')])).toBe('general');
  expect(pictureFor([gym('Chest'), gym('Legs')])).toBe('general');
  expect(pictureFor([gym('Mobility'), gym(null)])).toBe('general');
  expect(pictureFor([])).toBe('general');
});

test('es zählen die Sätze, nicht die Übungen; fehlende Angabe = ein Satz', () => {
  expect(pictureFor([gym('Legs', 6), gym('Chest', 1), gym('Back', 1)])).toBe('legs');
  expect(pictureFor([{ category: 'Gym', muscleGroup: 'Core' }, { category: 'Gym', muscleGroup: 'Core', sets: 0 }])).toBe('core');
});
