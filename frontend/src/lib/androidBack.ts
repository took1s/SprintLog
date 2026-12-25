// Zurück-Taste und Zurück-Geste der Android-App. MainActivity.java ruft window.sprintlogBack() auf:
// true = hier erledigt, false = nichts offen, Android legt die App in den Hintergrund.
import { isNative, nativePlatform } from './native';

/** Oberste Ebene schließen - derselbe Weg wie Escape am Rechner, damit es nur eine Regel dafür gibt. */
export function handleBack(): boolean {
  const layers = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
  const top = layers[layers.length - 1];
  if (!top) {
    // Kein Fenster offen, aber eine Unterseite (z. B. «План» → Рутины): ihr eigener Zurück-Knopf
    const back = document.querySelector<HTMLElement>('[data-back]');
    back?.click();
    return !!back;
  }
  const focused = document.activeElement;
  (focused && top.contains(focused) ? focused : top)
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  return true;
}

export function initAndroidBack(): void {
  if (isNative() && nativePlatform() === 'android') (window as { sprintlogBack?: () => boolean }).sprintlogBack = handleBack;
}
