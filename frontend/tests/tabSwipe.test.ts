// @vitest-environment happy-dom
// Wischen zwischen den Hauptseiten: Reihenfolge ohne Rundlauf, Wechsel mit und ohne Übergang des Browsers.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { neighbourTab, slide, TABS } from '../src/lib/tabSwipe';

const root = document.documentElement;
const settle = () => new Promise((r) => setTimeout(r));
const reduced = (on: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: on }));
type Doc = { startViewTransition?: unknown };

afterEach(() => { delete (document as Doc).startViewTransition; delete root.dataset.slide; vi.unstubAllGlobals(); });

describe('neighbourTab', () => {
  test('follows the order of the bar and stops at both ends', () => {
    expect(TABS.map((x) => neighbourTab(x.key, 1))).toEqual(['Training', 'Plan', 'Data', null]);
    expect(TABS.map((x) => neighbourTab(x.key, -1))).toEqual([null, 'Home', 'Training', 'Plan']);
    expect(neighbourTab('?', 1)).toBeNull();
  });
});

describe('slide', () => {
  test('older browser or reduced motion: the page changes at once', () => {
    reduced(false);
    const change = vi.fn();
    slide(1, change);
    expect(change).toHaveBeenCalledTimes(1);
    const start = vi.fn();
    (document as Doc).startViewTransition = start;
    reduced(true);
    slide(1, change);
    expect(change).toHaveBeenCalledTimes(2);
    expect(start).not.toHaveBeenCalled();
    expect(root.dataset.slide).toBeUndefined();
  });

  test('two quick swipes: the first end does not cut off the second transition, a skipped one is no error', async () => {
    reduced(false);
    const ends: (() => void)[] = [];
    (document as Doc).startViewTransition = (update: () => Promise<void>) => { void update(); return { ready: Promise.reject(new Error('skipped')), finished: new Promise<void>((r) => ends.push(r)) }; };
    const change = vi.fn();
    slide(1, change);
    expect(root.dataset.slide).toBe('next');
    slide(-1, change);
    ends[0]!();
    await settle();
    expect(root.dataset.slide).toBe('prev');
    ends[1]!();
    await settle();
    expect(root.dataset.slide).toBeUndefined();
    expect(change).toHaveBeenCalledTimes(2);
  });
});
