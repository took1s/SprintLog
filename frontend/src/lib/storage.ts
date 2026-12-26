// Sicherer Zugriff auf localStorage (kann im privaten Modus / bei vollem Speicher werfen).

const PREFIX = 'sprintlog';

export function readJson<T>(key: string, fallback: T): T;
export function readJson<T>(key: string): T | null;
export function readJson<T>(key: string, fallback: T | null = null): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): boolean {
  try {
    if (value === undefined || value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('[storage] write failed', key, e);
    return false;
  }
}

export function remove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

/** Globale Schlüssel (geräteweit). */
export const Keys = Object.freeze({
  token: 'sprintlog_jwt',          // bewusst wie in v2, damit Nutzer eingeloggt bleiben
  user: `${PREFIX}:user`,
  settings: `${PREFIX}:settings`,
  legacySets: 'sprintlog_sets',    // v2: laufende Einheit
  legacyQueue: 'sync_queue',       // v2: Offline-Warteschlange
  gyms: `${PREFIX}:gyms`,          // Studios dieses Geräts (Reihenfolge: erstes = Hauptstudio)
  currentGym: `${PREFIX}:gym`,     // zuletzt gewähltes Studio
});

/** Nutzerspezifische Schlüssel - verhindert, dass Daten von Konto A bei Konto B landen. */
export const userKeys = (userId: number) => ({
  exercises: `${PREFIX}:${userId}:exercises`,
  history: `${PREFIX}:${userId}:history`,
  historyToken: `${PREFIX}:${userId}:historyToken`, // Delta-Sync: `since` für den nächsten Abgleich
  favorites: `${PREFIX}:${userId}:favorites`,
  queue: `${PREFIX}:${userId}:queue`,
  session: `${PREFIX}:${userId}:session`,
  timer: `${PREFIX}:${userId}:timer`,
  programs: `${PREFIX}:${userId}:programs`,
  templates: `${PREFIX}:${userId}:templates`,
  wellness: `${PREFIX}:${userId}:wellness`,
  goals: `${PREFIX}:${userId}:goals`,
  routines: `${PREFIX}:${userId}:routines`,
  planned: `${PREFIX}:${userId}:planned`,
  aiChat: `${PREFIX}:${userId}:aiChat`,
  aiAnalysis: `${PREFIX}:${userId}:aiAnalysis`,
  athlete: `${PREFIX}:${userId}:athlete`,
  aiMemory: `${PREFIX}:${userId}:aiMemory`,
  fitnessTests: `${PREFIX}:${userId}:fitnessTests`,
  daily: `${PREFIX}:${userId}:daily`,
  protein: `${PREFIX}:${userId}:protein`,
  testDay: `${PREFIX}:${userId}:testDay`,
  /** Womit der Nutzer trainiert (Kopie + noch nicht gesendet). */
  sport: `${PREFIX}:${userId}:sport`,
  /** 'pending' = gerade registriert, die Start-Fragen stehen noch aus. */
  onboarding: `${PREFIX}:${userId}:onboarding`,
  /** Schon gesehene Ein-Satz-Hinweise (nur bei neuen Konten vorhanden). */
  hints: `${PREFIX}:${userId}:hints`,
  /** Kopie der Einwilligungen (Nachweis liegt im Konto). */
  consents: `${PREFIX}:${userId}:consents`,
  /** Übungskarte öffnet sich vor neuen Übungen von selbst: an/aus und schon gezeigte Übungen. */
  guide: `${PREFIX}:${userId}:guide`,
  routinePlayer: `${PREFIX}:${userId}:routinePlayer`,
  favoritesPending: `${PREFIX}:${userId}:favoritesPending`,
  schedulePending: `${PREFIX}:${userId}:schedulePending`,
});
export type UserKeys = ReturnType<typeof userKeys>;

export interface DecodedToken { userId: number | null; username: string | null; exp: number | null }

/** Liest Nutzer-ID und Name aus einem JWT (nur Anzeige/Zuordnung - geprüft wird der Token auf dem Server). */
export function decodeToken(token: string): DecodedToken {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const id = json.nameid ?? json['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
    const name = json.unique_name ?? json['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'];
    return { userId: id ? Number(id) : null, username: typeof name === 'string' ? name : null, exp: typeof json.exp === 'number' ? json.exp * 1000 : null };
  } catch {
    return { userId: null, username: null, exp: null };
  }
}

export function newClientId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return crypto.randomUUID();
  // Fallback für ältere Browser (RFC 4122 v4)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
