// Render Free legt den Server nach 15 min ohne Zugriffe schlafen, das Aufwachen dauert etwa eine Minute. So lange antwortet nicht
// unsere API: Anfragen hängen, oder das Gateway schickt 429, 502/503 oder seine eigene Ladeseite. Vor einer Anmeldung deshalb
// erst mit einer harmlosen Anfrage prüfen, ob die API da ist - das Passwort geht danach genau einmal raus.
import { ApiError, isApiError } from './api';

/** Pause zwischen zwei Versuchen. */
export const WAKE_INTERVAL_MS = 3_000;
/** So lange warten wir insgesamt (Render nennt etwa eine Minute). */
export const WAKE_LIMIT_MS = 120_000;
/** Ein Versuch zählt höchstens so viel: War die App im Hintergrund eingefroren, ist die Wartezeit sonst sofort verbraucht. */
const MAX_ATTEMPT_MS = 20_000;
/** Scheitert eine Anfrage so schnell, fehlt das Internet - ein schlafender Server lässt sie hängen. */
const FAST_FAILURE_MS = 2_000;
const OFFLINE_AFTER = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wartet, bis `probe` eine echte Antwort der API liefert. `probe` muss bei fremdem Inhalt werfen.
 * Wirft ApiError(0) ohne Internet und ApiError(503), wenn der Server auch nach WAKE_LIMIT_MS nicht antwortet.
 */
export async function waitForServer<T>(probe: () => Promise<T>): Promise<T> {
  let waited = 0;
  let fastFailures = 0;
  for (;;) {
    const startedAt = Date.now();
    try {
      return await probe();
    } catch (e) {
      const took = Date.now() - startedAt;
      const network = isApiError(e) && e.isNetwork;
      fastFailures = network && took < FAST_FAILURE_MS ? fastFailures + 1 : 0;
      if (fastFailures >= OFFLINE_AFTER) throw e;
      waited += Math.min(took, MAX_ATTEMPT_MS) + WAKE_INTERVAL_MS;
      if (waited >= WAKE_LIMIT_MS) throw new ApiError(503, 'server_asleep');
    }
    await sleep(WAKE_INTERVAL_MS);
  }
}
