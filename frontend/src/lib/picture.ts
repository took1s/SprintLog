// Bilder hinter den Kopfbereichen: welche es gibt und welches zu einer Einheit passt.
import { ref } from 'vue';

export type SessionPicture = 'press' | 'pull' | 'legs' | 'core' | 'field' | 'general';
export type PictureName = 'home' | 'plan' | 'data' | SessionPicture;

/** Wie viele Bilder gerade auf der Seite stehen (PagePicture zählt mit). */
export const pictures = ref(0);

interface PictureExercise { category?: string | null; muscleGroup?: string | null; sets?: number | null }

const GROUPS: Record<string, SessionPicture> = {
  Chest: 'press', Shoulders: 'press',
  Back: 'pull', Arms: 'pull',
  Legs: 'legs', 'Legs/Back': 'legs', 'Back/Legs': 'legs',
  Core: 'core',
};
const kindOf = (e: PictureExercise): SessionPicture => (e.category === 'Football' ? 'field' : GROUPS[e.muscleGroup ?? ''] ?? 'general');

/** Bild nach dem Schwerpunkt: die Gruppe mit mindestens der Hälfte der Sätze. Gleichstand oder bunt gemischt = allgemeines Bild. */
export function pictureFor(exercises: readonly PictureExercise[]): SessionPicture {
  const sets = new Map<SessionPicture, number>();
  let total = 0;
  for (const e of exercises) {
    const n = Math.max(1, e.sets ?? 1);
    total += n;
    sets.set(kindOf(e), (sets.get(kindOf(e)) ?? 0) + n);
  }
  const [top, second] = [...sets].sort((a, b) => b[1] - a[1]);
  return top && top[1] * 2 >= total && top[1] !== second?.[1] ? top[0] : 'general';
}
