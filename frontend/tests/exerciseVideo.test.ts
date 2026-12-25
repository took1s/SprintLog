// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import ExerciseVideoLink from '../src/components/ExerciseVideoLink.vue';
import { videoSearchUrl } from '../src/lib/exerciseVideo';
import { useAppStore } from '../src/stores/app';
import { useUiStore } from '../src/stores/ui';
import type { Exercise } from '../src/types';

const bench = { id: 1, name: 'Bench Press', category: 'Gym', muscleGroup: 'Chest', trackingType: 'WeightReps' } as Exercise;
beforeEach(() => { setActivePinia(createPinia()); localStorage.clear(); });

test('special characters stay inside the search text', () => {
  const url = new URL(videoSearchUrl('Жим & "тяга" #1 (скамья)', 'техника'));
  expect(url.origin + url.pathname).toBe('https://www.youtube.com/results');
  expect([...url.searchParams]).toEqual([['search_query', 'Жим & "тяга" #1 (скамья) техника']]);
  expect(url.hash).toBe('');
});

test('opens outside the app and gives YouTube no way back to it', () => {
  useAppStore().online = true;
  const a = mount(ExerciseVideoLink, { props: { exercise: bench } }).find('a');
  expect(a.attributes('target')).toBe('_blank');
  expect(a.attributes('rel')).toBe('noopener noreferrer');
  expect(new URL(a.attributes('href')!).searchParams.get('search_query')).toContain('Bench Press');
});

test('offline it explains itself instead of opening an empty page', async () => {
  useAppStore().online = false;
  const w = mount(ExerciseVideoLink, { props: { exercise: bench }, attachTo: document.body });
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  w.find('a').element.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(useUiStore().toasts.length).toBe(1);
  w.unmount();
});
