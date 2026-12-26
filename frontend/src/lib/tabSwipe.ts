// Wischen zwischen den vier Hauptseiten: Reihenfolge, Nachbar und der Übergang.
import { nextTick } from 'vue';

/** Reihenfolge = Position in der unteren Leiste. */
export const TABS = [
  { key: 'Home', label: 'nav.home', icon: 'home' }, { key: 'Training', label: 'nav.training', icon: 'gym' },
  { key: 'Plan', label: 'nav.plan', icon: 'plan' }, { key: 'Data', label: 'nav.data', icon: 'data' },
] as const;
export type TabKey = (typeof TABS)[number]['key'];

/** Nachbar in Wischrichtung (+1 = weiter); an den Enden ist Schluss, kein Rundlauf. */
export function neighbourTab(current: string, dir: -1 | 1): TabKey | null {
  const i = TABS.findIndex((x) => x.key === current);
  return i < 0 ? null : TABS[i + dir]?.key ?? null;
}

let running = 0;
/**
 * Seite wechseln und dabei seitlich schieben. Der Browser schiebt zwei fertige Bilder der Seiten (View Transitions), nicht die
 * Seiten selbst: ein Transform über die ganze Seite brachte Safari auf dem iPhone zum Absturz. Kann der Browser das nicht
 * (iOS vor 18) oder sind Bewegungen reduziert, wechselt die Seite sofort.
 */
export function slide(dir: -1 | 1, change: () => void): void {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { change(); return; }
  const id = ++running;
  const root = document.documentElement;
  root.dataset.slide = dir > 0 ? 'next' : 'prev';
  const step = document.startViewTransition(async () => { change(); await nextTick(); });
  step.ready.catch(() => undefined); // übersprungen (App im Hintergrund, nächster Wisch): die Seite ist trotzdem gewechselt
  void step.finished.catch(() => undefined).then(() => { if (id === running) delete root.dataset.slide; });
}
