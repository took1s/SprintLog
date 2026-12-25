// @vitest-environment happy-dom
// Rundgang: Reihenfolge, Zurück/Beenden, Start nach den Start-Fragen und Wiederholung.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { useAiStore } from '../src/stores/ai';
import { markNewcomer, useOnboardingStore } from '../src/stores/onboarding';
import { useTourStore } from '../src/stores/tour';
import { bubbleBelow, inView } from '../src/lib/tour';
import TourOverlay from '../src/components/TourOverlay.vue';

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
});

describe('tour', () => {
  test('four steps open their area, back works, finishing returns Home', () => {
    const app = useAppStore();
    const tour = useTourStore();
    tour.start();
    const seen = [app.tab];
    for (let i = 0; i < 3; i++) { tour.next(); seen.push(app.tab); }
    expect(seen).toEqual(['Home', 'Training', 'Plan', 'Data']);
    tour.back();
    expect(app.tab).toBe('Plan');
    tour.next();
    tour.next();
    expect([tour.open, app.tab]).toEqual([false, 'Home']);
  });

  test('starts once after the questions - also when they are skipped, never for existing accounts', () => {
    markNewcomer(7);
    const app = useAppStore();
    app.user = { userId: 7, username: 'tester' };
    const onboarding = useOnboardingStore();
    onboarding.hydrate();
    onboarding.finish();
    expect(useTourStore().open).toBe(true);
    useTourStore().finish();
    onboarding.hydrate();
    onboarding.finish(); // nichts offen: kein zweiter Rundgang
    expect(useTourStore().open).toBe(false);
  });

  test('works offline with ready texts and does not mention a missing coach', async () => {
    const tour = useTourStore();
    tour.start();
    const w = mount(TourOverlay, { global: { stubs: { transition: false } } });
    expect(w.text()).toContain('Your workout starts here');
    expect(w.find('[data-test=tour-back]').exists()).toBe(false);
    for (let i = 0; i < 3; i++) await w.find('[data-test=tour-next]').trigger('click');
    expect(useAiStore().enabled).toBe(false);
    expect(w.text()).toContain('See yourself improve here');
    await w.find('[data-test=tour-next]').trigger('click');
    await nextTick();
    expect(tour.open).toBe(false);
    w.unmount();
  });

  test('the bubble goes where there is room', () => {
    expect(bubbleBelow({ top: 100, left: 0, width: 10, height: 50 }, 800)).toBe(true);
    expect(bubbleBelow({ top: 700, left: 0, width: 10, height: 50 }, 800)).toBe(false);
    expect([inView({ top: 700, left: 0, width: 10, height: 50 }, 800), inView({ top: -300, left: 0, width: 10, height: 50 }, 800)]).toEqual([true, false]);
  });
});
