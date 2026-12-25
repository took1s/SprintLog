// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

let platform = 'android';
vi.mock('../src/lib/native', () => ({ isNative: () => platform !== 'web', nativePlatform: () => (platform === 'android' ? 'android' : 'ios') }));
import { handleBack, initAndroidBack } from '../src/lib/androidBack';

type Win = { sprintlogBack?: () => boolean };
let escapes: EventTarget[];
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') escapes.push(e.target!); };
beforeEach(() => { escapes = []; platform = 'android'; document.body.innerHTML = ''; delete (window as Win).sprintlogBack; window.addEventListener('keydown', onKey); });
afterEach(() => window.removeEventListener('keydown', onKey));

test('nichts offen: Android legt die App in den Hintergrund', () => {
  expect(handleBack()).toBe(false);
  expect(escapes).toEqual([]);
});

test('schließt nur die oberste Ebene, wie Escape', () => {
  document.body.innerHTML = '<div id="a" aria-modal="true"></div><div id="b" aria-modal="true"></div>';
  expect(handleBack()).toBe(true);
  expect(escapes).toEqual([document.getElementById('b')]);
});

test('Fokus im Fenster: das Ereignis beginnt dort (Fenster mit eigenem Escape)', () => {
  document.body.innerHTML = '<div aria-modal="true"><input id="i"></div>';
  document.getElementById('i')!.focus();
  handleBack();
  expect(escapes).toEqual([document.getElementById('i')]);
});

test('nur die Android-App bekommt die Brücke', () => {
  for (const p of ['web', 'ios']) { platform = p; initAndroidBack(); expect((window as Win).sprintlogBack).toBeUndefined(); }
  platform = 'android';
  initAndroidBack();
  expect((window as Win).sprintlogBack).toBe(handleBack);
});

test('Unterseite offen: ihr Zurück-Knopf, aber erst nach den Fenstern', () => {
  document.body.innerHTML = '<button data-back></button><div aria-modal="true"></div>';
  const clicked = vi.fn();
  document.querySelector('[data-back]')!.addEventListener('click', clicked);
  expect(handleBack()).toBe(true);
  expect(clicked).not.toHaveBeenCalled();
  document.querySelector('[aria-modal]')!.remove();
  expect(handleBack()).toBe(true);
  expect(clicked).toHaveBeenCalledOnce();
});
