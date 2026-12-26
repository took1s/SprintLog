// Tageslicht für den Modus "Auto": reine Rechnung aus Uhrzeit und Datum - ohne DOM, ohne Standort.
// Daraus folgt das Farbschema der ganzen App und damit auch, ob «Главная» das Tag- oder das Nachtbild zeigt.

export type SkyMode = 'auto' | 'day' | 'night' | 'red';
export interface SunTimes { rise: number; set: number }

/** Breitengrad ohne Standortabfrage: Mitteleuropa. Weit im Süden oder Norden stimmen die Zeiten nur ungefähr. */
const LATITUDE = 50;
/** Sonnenhöchststand nach Winterzeit, Mitte der mitteleuropäischen Zeitzone. */
const SOLAR_NOON = 12.3;
/** So lange nach Sonnenaufgang (und vor Sonnenuntergang) gilt noch die Dämmerung als dunkel, in Stunden. */
const TWILIGHT = 0.55;

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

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

/** Ist die App in diesem Modus gerade hell? Feste Modi hängen nicht von der Uhr ab. */
export function isLight(mode: SkyMode, now: Date): boolean {
  if (mode !== 'auto') return mode === 'day';
  const { rise, set } = sunTimes(now);
  const h = hourOf(now);
  return Math.min(h - rise, set - h) >= TWILIGHT;
}
