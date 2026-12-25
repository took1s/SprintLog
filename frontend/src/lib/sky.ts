// Himmel über «Главная»: reine Rechnung aus Uhrzeit, Datum und Modus - ohne DOM, ohne Trainingsdaten, ohne Standort.
// Dieselbe Rechnung sagt auch, ob der Himmel gerade hell ist; daraus folgt im Modus "Auto" das Farbschema der ganzen App.
// So passen Schriftfarbe und Himmel immer zusammen.

export type SkyMode = 'auto' | 'day' | 'night' | 'red';
export type Rgb = readonly [number, number, number];
/** Verlauf: oben (Datum), Mitte (Unterzeile), Horizont. */
export type SkyColors = readonly [Rgb, Rgb, Rgb];

export interface SunTimes { rise: number; set: number }
export interface Orb { /** Bahn über den Himmel: 0 = links am Horizont, 1 = rechts am Horizont. */ x: number; /** Höhe 0-1 (unter 0: hinter den Hügeln). */ y: number; visible: boolean }
export interface SkyState {
  mode: SkyMode;
  colors: SkyColors;
  light: boolean;
  sun: Orb;
  moon: Orb;
  /** 0 = Sonne hoch, 1 = Sonne am Horizont (wärmere Farbe). */
  sunWarm: number;
  stars: number;
  lamps: number;
  fog: number;
  /** Farben, die sich aus dem Himmel ergeben: ferne und nahe Hügel, Nebel. */
  hills: readonly [Rgb, Rgb];
  fogColor: Rgb;
}

/** Breitengrad ohne Standortabfrage: Mitteleuropa. Weit im Süden oder Norden stimmen die Zeiten nur ungefähr. */
const LATITUDE = 50;
/** Sonnenhöchststand nach Winterzeit, Mitte der mitteleuropäischen Zeitzone. */
const SOLAR_NOON = 12.3;
/** Flutlicht geht um diese Zeit aus. */
const LAMPS_OFF = 23;

const NIGHT: SkyColors = [[4, 10, 34], [12, 26, 68], [24, 46, 108]];
const TWILIGHT: SkyColors = [[38, 40, 98], [70, 56, 112], [240, 146, 104]];
const DAY: SkyColors = [[127, 178, 236], [176, 210, 246], [220, 236, 253]];
const RED: SkyColors = [[5, 2, 6], [18, 5, 10], [42, 9, 17]];

const GROUND: Rgb = [13, 28, 74];
const RED_GROUND: Rgb = [14, 4, 8];

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const mix = (a: Rgb, b: Rgb, f: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * f)) as unknown as Rgb;
const mixSky = (a: SkyColors, b: SkyColors, f: number): SkyColors => [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];

export const hourOf = (d: Date): number => d.getHours() + d.getMinutes() / 60;

function dayOfYear(d: Date): number {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86_400_000) + 1;
}

/** Sommerzeit? Verglichen mit Januar und Juli desselben Jahres. */
function isDst(d: Date): boolean {
  const winter = Math.max(new Date(d.getFullYear(), 0, 1).getTimezoneOffset(), new Date(d.getFullYear(), 6, 1).getTimezoneOffset());
  return d.getTimezoneOffset() < winter;
}

/** Auf- und Untergang in Ortszeit (Stunden), ungefähr nach Datum. */
export function sunTimes(date: Date, dst = isDst(date)): SunTimes {
  const declination = -23.44 * Math.cos((2 * Math.PI * (dayOfYear(date) + 10)) / 365);
  const rad = Math.PI / 180;
  // -0,83°: Sonnenrand und Lichtbrechung am Horizont
  const cosH = (Math.sin(-0.83 * rad) - Math.sin(LATITUDE * rad) * Math.sin(declination * rad)) / (Math.cos(LATITUDE * rad) * Math.cos(declination * rad));
  const half = Math.acos(clamp(cosH, -1, 1)) / rad / 15;
  const noon = SOLAR_NOON + (dst ? 1 : 0);
  return { rise: noon - half, set: noon + half };
}

const orb = (x: number): Orb => ({ x, y: Math.sin(Math.PI * clamp(x, -0.2, 1.2)), visible: x > -0.1 && x < 1.1 });
const HIDDEN: Orb = { x: 0, y: -1, visible: false };

/**
 * Tageslicht: 0 = Dämmerung, 1 = heller Tag. Der mittlere Bereich wird übersprungen: auf mittelhellem Himmel wäre weder
 * dunkle noch weiße Schrift gut lesbar (geprüft in tests/sky.test.ts für jede Minute).
 */
const SKIP_FROM = 0.12;
const SKIP_TO = 0.72;
const jump = (f: number) => (f < 0.5 ? f * 2 * SKIP_FROM : SKIP_TO + (f - 0.5) * 2 * (1 - SKIP_TO));

function autoColors(h: number, { rise, set }: SunTimes): { colors: SkyColors; light: boolean } {
  // Abstand zum Horizont in Stunden: negativ = Nacht, positiv = Tag
  const above = Math.min(h - rise, set - h);
  if (above <= -1.1) return { colors: NIGHT, light: false };
  if (above < 0) return { colors: mixSky(TWILIGHT, NIGHT, -above / 1.1), light: false };
  const f = clamp(above / 1.1);
  return { colors: mixSky(TWILIGHT, DAY, jump(f)), light: f >= 0.5 };
}

export function skyState(mode: SkyMode, now: Date): SkyState {
  const s = baseState(mode, now);
  const ground = mode === 'red' ? RED_GROUND : GROUND;
  return {
    ...s,
    hills: [mix(s.colors[2], ground, 0.42), mix(s.colors[2], ground, 0.78)],
    fogColor: mode === 'red' ? [104, 92, 104] : mix([255, 255, 255], [142, 166, 220], s.stars),
  };
}

function baseState(mode: SkyMode, now: Date): Omit<SkyState, 'hills' | 'fogColor'> {
  const h = hourOf(now);
  const sun = sunTimes(now);
  const evening = h < LAMPS_OFF ? 1 : 0;

  if (mode === 'day') {
    const x = 0.2 + 0.6 * (h / 24); // fester Tag: die Sonne steht immer am Himmel und wandert nur langsam
    return { mode, colors: DAY, light: true, sun: orb(x), moon: HIDDEN, sunWarm: 0, stars: 0, lamps: 0, fog: 0.4 };
  }
  if (mode === 'night' || mode === 'red') {
    const x = 0.2 + 0.6 * (((h + 12) % 24) / 24); // Mitternacht = höchster Stand
    return { mode, colors: mode === 'red' ? RED : NIGHT, light: false, sun: HIDDEN, moon: orb(x), sunWarm: 0, stars: 1, lamps: h >= 17 ? evening : 0, fog: 1 };
  }

  const night = 24 - (sun.set - sun.rise);
  const { colors, light } = autoColors(h, sun);
  const s = orb((h - sun.rise) / (sun.set - sun.rise));
  const m = orb(((h - sun.set + 24) % 24) / night);
  const dark = clamp(Math.max(sun.rise - h, h - sun.set));
  return {
    mode, colors, light, sun: s, moon: m,
    sunWarm: clamp(1 - s.y * 2),
    stars: dark,
    lamps: h > 12 ? clamp((h - sun.set + 0.5) * 2) * evening : 0,
    // Morgens am dichtesten
    fog: 0.4 + 0.6 * Math.max(dark, clamp(1 - Math.abs(h - sun.rise) / 3)),
  };
}
