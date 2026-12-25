// @vitest-environment happy-dom
// Wischen zwischen Daten-Abschnitten: auch wenn der angefasste Inhalt mitten in der Geste ausgetauscht wird.
import { expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import { useSwipeNav } from '../src/lib/scrub';

const fire = (el: EventTarget, type: string, x: number, id = 1) =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: 200 }));

async function setup() {
  const onSwipe = vi.fn();
  const w = mount(defineComponent({ setup() {
    const el = ref<HTMLElement | null>(null);
    useSwipeNav(el, onSwipe);
    return () => h('div', { ref: el }, [h('p', { class: 'old' }), h('p', { class: 'new' })]);
  } }), { attachTo: document.body });
  await nextTick(); // Listener hängen erst nach dem Einbau
  return { w, onSwipe, old: w.get('.old').element, next: w.get('.new').element };
}

it('normales Wischen in beide Richtungen', async () => {
  const { w, onSwipe, next } = await setup();
  fire(next, 'pointerdown', 300); fire(next, 'pointerup', 100);
  fire(next, 'pointerdown', 80); fire(next, 'pointerup', 300);
  expect(onSwipe.mock.calls).toEqual([[1], [-1]]);
  w.unmount();
});

it('Inhalt verschwindet mitten in der Geste: Wischen zählt und das nächste geht auch', async () => {
  const { w, onSwipe, old, next } = await setup();
  fire(old, 'pointerdown', 80);
  old.remove(); // Übergang zum neuen Abschnitt; der Browser meldet das Loslassen dann außerhalb des Inhalts
  fire(document.body, 'pointerup', 300);
  expect(onSwipe.mock.calls).toEqual([[-1]]);
  fire(next, 'pointerdown', 300); fire(next, 'pointerup', 100);
  expect(onSwipe).toHaveBeenLastCalledWith(1);
  w.unmount();
});

it('abgebrochene Geste (Scrollen) wechselt nichts', async () => {
  const { w, onSwipe, next } = await setup();
  fire(next, 'pointerdown', 300); fire(next, 'pointercancel', 200); fire(next, 'pointerup', 100);
  expect(onSwipe).not.toHaveBeenCalled();
  w.unmount();
});
