// Wischen zwischen den vier Hauptseiten: Reihenfolge, Nachbar und das Ziehen mit dem Finger.
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { ownSwipe, suppressClickOn } from '@/lib/scrub';

/** Reihenfolge = Position in der unteren Leiste. */
export const TABS = [
  { key: 'Home', label: 'nav.home', icon: 'home' }, { key: 'Training', label: 'nav.training', icon: 'gym' },
  { key: 'Plan', label: 'nav.plan', icon: 'plan' }, { key: 'Data', label: 'nav.data', icon: 'data' },
] as const;
export type TabKey = (typeof TABS)[number]['key'];
type Dir = -1 | 1;

/** Nachbar in Wischrichtung (+1 = weiter); an den Enden ist Schluss, kein Rundlauf. */
export function neighbourTab(current: string, dir: Dir): TabKey | null {
  const i = TABS.findIndex((x) => x.key === current);
  return i < 0 ? null : TABS[i + dir]?.key ?? null;
}

/** Seitliche Bewegung, ab der die Seite mitgeht (vorher könnte es ein Tipp oder Scrollen sein). */
const SLOP = 8;
/** Beim Loslassen: weit genug gezogen oder in dieselbe Richtung geschnippt (px/ms)? Zurückgeschnippt = bleiben. */
export function turnsPage(dx: number, speed: number, width: number): boolean {
  const along = speed * Math.sign(dx);
  return Math.abs(dx) > 20 && along > -0.2 && (along > 0.3 || Math.abs(dx) > width * 0.4);
}
/** Am ersten und letzten Bereich gibt die Seite nur ein wenig nach. */
export const resist = (dx: number) => dx * 0.22;

/**
 * Die Seite geht mit dem Finger mit, der Nachbar steht daneben und fährt mit herein.
 * Bewegt werden nur die beiden Seiten, direkt am Element (kein Neuzeichnen durch Vue) und nur solange der Finger liegt oder die
 * Seite einrastet: dauerhafte Ebenen über lange Seiten brachten Safari auf dem iPhone zum Absturz.
 * Der Nachbar bleibt nach dem Einrasten dasselbe Element, es wird nichts zweimal aufgebaut.
 */
export function useTabSwipe(root: Ref<HTMLElement | null>, tab: Ref<TabKey>, enabled: () => boolean, onTurn: () => void) {
  /** Seite, die gerade daneben steht. */
  const next = ref<TabKey | null>(null);
  let start: { x: number; y: number; id: number } | null = null;
  let dir: Dir = 1;
  let dragging = false;
  let placed = false;
  let dx = 0;
  let trail: { x: number; t: number }[] = [];
  let timer = 0;
  let done: (() => void) | null = null;

  const pane = (key: string | null) => (key ? root.value?.querySelector<HTMLElement>(`[data-pane="${key}"]`) ?? null : null);
  const width = () => window.innerWidth;

  function move(x: number, ms = 0) {
    for (const [el, from] of [[pane(tab.value), 0], [pane(next.value), dir * width()]] as const) {
      if (!el) continue;
      el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.22, 0.8, 0.3, 1)` : 'none';
      el.style.transform = `translate3d(${x + from}px, 0, 0)`;
    }
  }
  function clear() {
    window.clearTimeout(timer);
    done = null;
    dragging = placed = false;
    dx = 0;
    root.value?.querySelectorAll<HTMLElement>('[data-pane]').forEach((el) => { el.style.transform = el.style.transition = el.style.top = ''; });
    delete document.documentElement.dataset.dragging;
    next.value = null;
  }
  /** Nachbar in dieser Richtung daneben stellen, auf Höhe des sichtbaren Ausschnitts (er beginnt immer oben). */
  function place(to: Dir) {
    dir = to;
    next.value = neighbourTab(tab.value, to);
    void nextTick(() => {
      if (!dragging) return;
      const el = pane(next.value);
      if (el) el.style.top = `${window.scrollY}px`;
      move(next.value ? dx : resist(dx));
    });
  }
  function settle(turn: boolean) {
    const target = turn ? -dir * width() : 0;
    const from = next.value ? dx : resist(dx);
    const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.round(140 + 140 * Math.min(1, Math.abs(target - from) / width()));
    const to = next.value;
    done = () => {
      clear();
      if (!turn || !to) return;
      tab.value = to;
      void nextTick(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    };
    if (turn) onTurn();
    if (!ms) { done(); return; }
    move(target, ms);
    timer = window.setTimeout(() => done?.(), ms);
  }

  const down = (e: PointerEvent) => {
    if (start) { if (e.pointerId !== start.id) { start = null; if (dragging) { dragging = false; settle(false); } } return; } // zweiter Finger: kein Wisch
    done?.(); // die letzte Seite rastet noch ein: sofort fertig, schnelles Weiterblättern geht nicht verloren
    if (e.pointerType === 'mouse' || e.clientX < 24 || ownSwipe(e.target, root.value) || !enabled()) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    trail = [{ x: e.clientX, t: performance.now() }];
  };
  const drag = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const [x, y] = [e.clientX - start.x, e.clientY - start.y];
    if (!dragging) {
      if (Math.max(Math.abs(x), Math.abs(y)) < SLOP) return;
      if (Math.abs(x) < Math.abs(y) * 1.3) { start = null; return; } // Scrollen
      dragging = true;
      document.documentElement.dataset.dragging = '';
      start.x += Math.sign(x) * SLOP; // sonst springt die Seite um die ersten Pixel
    }
    const now = performance.now();
    trail = [...trail.filter((p) => now - p.t < 90), { x: e.clientX, t: now }];
    dx = e.clientX - start.x;
    // Erste Bewegung oder über den Anfang hinaus zurückgezogen: Nachbar dieser Seite
    const to = dx < 0 ? 1 : -1;
    if (!placed || (dx && to !== dir)) { placed = true; place(to); }
    else move(next.value ? dx : resist(dx));
  };
  const up = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    if (dragging) dx = e.clientX - start.x;
    start = null;
    if (!dragging) return;
    if (root.value) suppressClickOn(root.value);
    const first = trail[0]!;
    const ms = performance.now() - first.t;
    const speed = ms > 0 ? (e.clientX - first.x) / ms : 0;
    dragging = false;
    settle(!!next.value && Math.sign(-dx) === dir && turnsPage(dx, speed, width()));
  };
  const cancel = (e: PointerEvent) => { if (start && e.pointerId === start.id) { start = null; if (dragging) { dragging = false; settle(false); } } };

  let bound: HTMLElement | null = null;
  const unbind = () => {
    bound?.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', drag);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    bound = start = null;
  };
  watch(root, (el) => {
    unbind();
    if (!el) return;
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', drag, { passive: true });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    bound = el;
  }, { immediate: true, flush: 'post' });
  // Bereich von außen gewechselt (Leiste, Erinnerung): angefangenes Ziehen verwerfen
  watch(tab, () => { start = null; if (next.value || dragging) clear(); }, { flush: 'sync' });
  onBeforeUnmount(() => { unbind(); clear(); });

  return { next };
}
