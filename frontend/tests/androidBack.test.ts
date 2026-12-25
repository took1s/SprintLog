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

test('Übungskatalog offen: zurück zur «Тренировка», ein Fenster darüber geht zuerst zu', () => {
  document.body.innerHTML = '<button data-back></button><div id="a" aria-modal="true"></div>';
  let back = 0;
  document.querySelector('[data-back]')!.addEventListener('click', () => { back += 1; });
  handleBack();
  expect([escapes.length, back]).toEqual([1, 0]);
  document.getElementById('a')!.remove();
  expect(handleBack()).toBe(true);
  expect([escapes.length, back]).toEqual([1, 1]);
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
