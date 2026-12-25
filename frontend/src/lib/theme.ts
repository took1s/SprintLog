// Erscheinungsbild: Theme (Charakter) + Farbschema (hell/dunkel/automatisch).
//
// Wird VOR dem Mount der App angewendet (main.ts), damit es kein Aufflackern im falschen Theme gibt.
// Gespeichert geräteweit (nicht pro Konto) - der Login-Bildschirm soll schon richtig aussehen.

import { ref, watch } from 'vue';
import { Keys, readJson, writeJson } from './storage';
import { syncStatusBar } from './native';
import { skyState, type SkyMode } from './sky';

/**
 * Hauptauswahl sind vier Modi (Auto, Tag, Nacht, Roter Mond) mit dem lebenden Himmel auf «Главная». Gespeichert werden sie
 * als Theme + Schema: sky+auto, sky+light, sky+dark, redmoon - so bleibt das Format des Speichers gleich.
 * Die übrigen Themes stehen unter "Andere Themes" und haben einen schlichten Hintergrund.
 */
export const SKY_THEMES = ['sky', 'redmoon'] as const;
export const OTHER_THEMES = ['matchday', 'pitch', 'clean', 'midnight', 'mono', 'striker', 'halloween'] as const;
export const THEMES = [...SKY_THEMES, ...OTHER_THEMES] as const;
export type ThemeName = (typeof THEMES)[number];
export const SCHEMES = ['auto', 'light', 'dark'] as const;
export type SchemePreference = (typeof SCHEMES)[number];

export interface Appearance { theme: ThemeName; scheme: SchemePreference }

export const APPEARANCE_KEY = 'sprintlog:appearance';
export const DEFAULT_APPEARANCE: Appearance = Object.freeze({ theme: 'sky', scheme: 'auto' });
/** Version der gespeicherten Auswahl: 3 = der Himmel ist Standard für neue Nutzer (2: Matchday, 1: Pitch Night). */
export const APPEARANCE_VERSION = 3;
/** Standard aus der Zeit vor Version 2: Wer nie gewählt hat, sah dieses Theme. */
const FIRST_DEFAULT_THEME: ThemeName = 'pitch';

/** Vorschaufarben für die Auswahl in den Einstellungen (gleich wie in themes.css: Hintergrund, Karte, Akzent). */
export const THEME_SWATCHES: Record<ThemeName, Record<'light' | 'dark', [string, string, string]>> = {
  sky: { dark: ['#060d24', '#101c40', '#f3f7ff'], light: ['#e9f1fb', '#ffffff', '#0a1638'] },
  redmoon: { dark: ['#080305', '#1e0c11', '#ff4a3f'], light: ['#080305', '#1e0c11', '#ff4a3f'] },
  matchday: { dark: ['#0b0c0c', '#181919', '#c8f248'], light: ['#f2f2ee', '#ffffff', '#c8f248'] },
  pitch: { dark: ['#0e1311', '#161d1a', '#c6ff3d'], light: ['#f1f4ed', '#ffffff', '#c6ff3d'] },
  clean: { dark: ['#11110f', '#1c1b18', '#ff6a33'], light: ['#f6f5f2', '#ffffff', '#e84810'] },
  midnight: { dark: ['#090b14', '#131727', '#7c8cff'], light: ['#f3f4fb', '#ffffff', '#4f46e5'] },
  mono: { dark: ['#080808', '#121212', '#ff3328'], light: ['#f2f2f0', '#ffffff', '#d60600'] },
  striker: { dark: ['#060a18', '#0c1328', '#2e8cff'], light: ['#f0f5fc', '#ffffff', '#146ef5'] },
  halloween: { dark: ['#120c1c', '#1c142a', '#ff7a1a'], light: ['#f8f4ef', '#ffffff', '#ff7a1a'] },
};

/** Saison-Themes: in diesem Zeitraum in der Auswahl als "Saison" markiert (Monat 1-12, Tag). */
export const SEASONAL: Partial<Record<ThemeName, { from: [number, number]; to: [number, number] }>> = {
  halloween: { from: [10, 1], to: [11, 15] },
};

/** Ist das Theme gerade in seiner Saison? */
export function inSeason(theme: ThemeName, date = new Date()): boolean {
  const s = SEASONAL[theme];
  if (!s) return false;
  const v = (date.getMonth() + 1) * 100 + date.getDate();
  return v >= s.from[0] * 100 + s.from[1] && v <= s.to[0] * 100 + s.to[1];
}

export function sanitizeAppearance(value: Partial<Appearance> | null | undefined): Appearance {
  return {
    theme: THEMES.includes(value?.theme as ThemeName) ? (value!.theme as ThemeName) : DEFAULT_APPEARANCE.theme,
    scheme: SCHEMES.includes(value?.scheme as SchemePreference) ? (value!.scheme as SchemePreference) : DEFAULT_APPEARANCE.scheme,
  };
}

const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

/** "auto" -> tatsächliches Schema des Systems. */
export function resolveScheme(preference: SchemePreference, systemDark = media?.matches ?? true): 'light' | 'dark' {
  return preference === 'auto' ? (systemDark ? 'dark' : 'light') : preference;
}

export const isSky = (theme: ThemeName): boolean => (SKY_THEMES as readonly string[]).includes(theme);

/** Gewählter Himmels-Modus; null bei den Themes ohne Himmel. */
export function skyModeOf({ theme, scheme }: Appearance): SkyMode | null {
  if (theme === 'redmoon') return 'red';
  if (theme !== 'sky') return null;
  return scheme === 'light' ? 'day' : scheme === 'dark' ? 'night' : 'auto';
}

/** Hell oder dunkel für die ganze App: mit Himmel nach dem Himmel (Auto = Tageszeit), sonst nach System/Wahl. */
export function schemeOf(a: Appearance, now = new Date()): 'light' | 'dark' {
  const mode = skyModeOf(a);
  return mode ? (skyState(mode, now).light ? 'light' : 'dark') : resolveScheme(a.scheme);
}

type StoredAppearance = Partial<Appearance> & { v?: number };

/**
 * Neuer Standard nur für neue Nutzer. Wer die App schon benutzt, behält genau das, was er sieht; `offer` meldet, dass die
 * App ihm den neuen Look einmal anbieten soll (App.vue) - umgestellt wird erst, wenn er zustimmt.
 */
export function migrateAppearance(stored: StoredAppearance | null, knownUser: boolean): { value: Appearance; offer: boolean } {
  if (!stored) return knownUser ? { value: { theme: FIRST_DEFAULT_THEME, scheme: 'auto' }, offer: true } : { value: DEFAULT_APPEARANCE, offer: false };
  if ((stored.v ?? 1) >= APPEARANCE_VERSION) return { value: sanitizeAppearance(stored), offer: false };
  const value = sanitizeAppearance({ ...stored, theme: stored.theme ?? FIRST_DEFAULT_THEME });
  return { value, offer: knownUser && !isSky(value.theme) };
}

const stored = readJson<StoredAppearance>(APPEARANCE_KEY);
const initial = migrateAppearance(stored, readJson(Keys.user) != null);
export const appearance = ref<Appearance>({ ...initial.value });
/** Bisheriger Nutzer, der den neuen Look noch nicht kennt: einmal anbieten. */
export const newLookOffer = ref(initial.offer);
if ((stored?.v ?? 1) < APPEARANCE_VERSION) writeJson(APPEARANCE_KEY, { ...initial.value, v: APPEARANCE_VERSION });

/** Uhr für Himmel und Auto-Modus: eine Quelle, damit Schriftfarbe und Himmel gleichzeitig wechseln. */
export const skyClock = ref(new Date());
/** Aufgelöstes Schema (für Komponenten, z. B. Diagrammfarben neu zeichnen). */
export const activeScheme = ref<'light' | 'dark'>(schemeOf(appearance.value));

export function applyAppearance(next: Appearance = appearance.value, root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement): void {
  skyClock.value = new Date();
  const scheme = schemeOf(next, skyClock.value);
  activeScheme.value = scheme;
  void syncStatusBar(scheme);
  if (!root) return;
  root.dataset.theme = next.theme;
  root.dataset.scheme = scheme;
  root.classList.toggle('dark', scheme === 'dark');
  // Statusleiste/Browser-Rahmen in der Hintergrundfarbe des Themes
  const meta = root.ownerDocument.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_SWATCHES[next.theme][scheme][0]);
}

let started = false;
/** Einmalig beim Start: anwenden, auf Systemwechsel reagieren, Änderungen speichern. */
export function initAppearance(): void {
  applyAppearance();
  if (started) return;
  started = true;
  media?.addEventListener?.('change', () => { if (appearance.value.scheme === 'auto') applyAppearance(); });
  // Einmal pro Minute und beim Zurückkehren in die App - im Hintergrund steht die Uhr
  const tick = () => {
    if (document.visibilityState === 'hidden') return;
    skyClock.value = new Date();
    if (schemeOf(appearance.value, skyClock.value) !== activeScheme.value) applyAppearance();
  };
  window.setInterval(tick, 60_000);
  document.addEventListener('visibilitychange', tick);
  watch(appearance, (value) => { writeJson(APPEARANCE_KEY, { ...value, v: APPEARANCE_VERSION }); applyAppearance(value); }, { deep: true });
}

export function setTheme(theme: ThemeName): void { appearance.value = { ...appearance.value, theme }; }
export function setScheme(scheme: SchemePreference): void { appearance.value = { ...appearance.value, scheme }; }

export function setSkyMode(mode: SkyMode): void {
  appearance.value = mode === 'red' ? { ...appearance.value, theme: 'redmoon' } : { theme: 'sky', scheme: mode === 'day' ? 'light' : mode === 'night' ? 'dark' : 'auto' };
}

/** Aktueller Wert eines Farb-Tokens als CSS-Farbe (für Canvas-Diagramme, die keine CSS-Variablen kennen). */
export function tokenColor(name: string, alpha = 1, root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement): string {
  const raw = root ? getComputedStyle(root).getPropertyValue(`--c-${name}`).trim() : '';
  const rgb = raw || '128 128 128';
  return alpha >= 1 ? `rgb(${rgb})` : `rgb(${rgb} / ${alpha})`;
}
