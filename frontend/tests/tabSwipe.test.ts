// @vitest-environment happy-dom
// Wischen zwischen den Hauptseiten: Reihenfolge ohne Rundlauf, wann umgeblättert wird, Nachbar steht beim Ziehen daneben.
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { computed, defineComponent, h, nextTick, ref } from 'vue';
import { neighbourTab, TABS, turnsPage, useTabSwipe, type TabKey } from '../src/lib/tabSwipe';

describe('neighbourTab', () => {
  test('follows the order of the bar and stops at both ends', () => {
    expect(TABS.map((x) => neighbourTab(x.key, 1))).toEqual(['Training', 'Plan', 'Data', null]);
    expect(TABS.map((x) => neighbourTab(x.key, -1))).toEqual([null, 'Home', 'Training', 'Plan']);
    expect(neighbourTab('?', 1)).toBeNull();
  });
});

test('turnsPage: far enough or a flick, not when flicked back', () => {
  expect(turnsPage(-200, 0, 390)).toBe(true);
  expect(turnsPage(-60, -0.8, 390)).toBe(true);
  expect(turnsPage(-60, 0, 390)).toBe(false);
  expect(turnsPage(-200, 0.6, 390)).toBe(false);
  expect(turnsPage(-10, -2, 390)).toBe(false);
});

describe('useTabSwipe', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('innerWidth', 390); window.scrollTo = vi.fn() as never; });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  async function setup(first: TabKey = 'Training', enabled = true) {
    const tab = ref<TabKey>(first);
    const w = mount(defineComponent(() => {
      const root = ref<HTMLElement | null>(null);
      const { next } = useTabSwipe(root, tab, () => enabled, () => undefined);
      const panes = computed(() => (next.value ? [tab.value, next.value] : [tab.value]));
      return () => h('main', { ref: root }, panes.value.map((k) => h('div', { key: k, 'data-pane': k }, k)));
    }), { attachTo: document.body });
    const fire = async (type: string, x: number, y = 300, id = 1) => {
      w.element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: y }));
      vi.advanceTimersByTime(16);
      await nextTick();
    };
    const panes = () => w.findAll<HTMLElement>('[data-pane]').map((p) => [p.text(), p.element.style.transform]);
    await nextTick(); // die Gesten hängen sich nach dem Einbau an
    return { tab, w, fire, panes };
  }

  test('both pages follow the finger, the neighbour stays the same element after the turn', async () => {
    const { tab, w, fire, panes } = await setup();
    await fire('pointerdown', 300); await fire('pointermove', 280); await fire('pointermove', 100);
    expect(panes()).toEqual([['Training', 'translate3d(-192px, 0, 0)'], ['Plan', 'translate3d(198px, 0, 0)']]);
    expect(tab.value).toBe('Training');
    const plan = w.get('[data-pane=Plan]').element;
    await fire('pointerup', 100);
    vi.runAllTimers(); await nextTick();
    expect(tab.value).toBe('Plan');
    expect(panes()).toEqual([['Plan', '']]);
    expect(w.get('[data-pane=Plan]').element).toBe(plan);
    expect(document.documentElement.dataset.dragging).toBeUndefined();
    w.unmount();
  });

  test('pulled back across the start: the other neighbour; let go early: stays', async () => {
    const { tab, w, fire, panes } = await setup();
    await fire('pointerdown', 200); await fire('pointermove', 170); await fire('pointermove', 260);
    expect(panes().map((p) => p[0])).toEqual(['Training', 'Home']);
    await fire('pointermove', 210);
    vi.advanceTimersByTime(300);
    await fire('pointermove', 210); await fire('pointerup', 210);
    vi.runAllTimers(); await nextTick();
    expect([tab.value, panes()]).toEqual(['Training', [['Training', '']]]);
    w.unmount();
  });

  test('scrolling, second finger, cancelled by the browser, switched off: no turn', async () => {
    const { tab, w, fire, panes } = await setup();
    await fire('pointerdown', 300); await fire('pointermove', 290, 340); await fire('pointermove', 60, 340); await fire('pointerup', 60, 340);
    expect(panes()).toHaveLength(1);
    await fire('pointerdown', 300); await fire('pointermove', 100); await fire('pointerdown', 200, 300, 2); vi.runAllTimers(); await nextTick();
    await fire('pointerdown', 300); await fire('pointermove', 100); await fire('pointercancel', 100); vi.runAllTimers(); await nextTick();
    expect([tab.value, panes()]).toEqual(['Training', [['Training', '']]]);
    w.unmount();
    const off = await setup('Training', false);
    await off.fire('pointerdown', 300); await off.fire('pointermove', 100);
    expect(off.panes()).toHaveLength(1);
    off.w.unmount();
  });

  test('a quick second swipe finishes the first; a change from outside drops the drag; the end only gives a little', async () => {
    const { tab, w, fire, panes } = await setup();
    await fire('pointerdown', 300); await fire('pointermove', 60); await fire('pointerup', 60);
    await fire('pointerdown', 300);
    expect(tab.value).toBe('Plan');
    await fire('pointermove', 100);
    expect(panes().map((p) => p[0])).toEqual(['Plan', 'Data']);
    tab.value = 'Data'; await nextTick();
    expect(panes()).toEqual([['Data', '']]);
    await fire('pointerup', 100);
    await fire('pointerdown', 300); await fire('pointermove', 192);
    expect(panes()).toEqual([['Data', 'translate3d(-22px, 0, 0)']]);
    await fire('pointerup', 192); vi.runAllTimers(); await nextTick();
    expect([tab.value, panes()]).toEqual(['Data', [['Data', '']]]);
    w.unmount();
  });
});
