// Pausenlänge in den Einstellungen: immer eine ganze Zahl in Grenzen. Ein leeres Feld hieß früher "0 Sekunden",
// der Timer war sofort zu Ende - jetzt bleibt der letzte gültige Wert stehen.
export const REST_MIN = 10;
export const REST_MAX = 900;
/** Schritt der Knöpfe, derselbe wie im laufenden Timer. */
export const REST_STEP = 15;

/** Eingabe oder gespeicherter Wert als gültige Sekunden; Unlesbares wird zu `fallback`. */
export function restSeconds(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(REST_MAX, Math.max(REST_MIN, Math.round(n)));
}
