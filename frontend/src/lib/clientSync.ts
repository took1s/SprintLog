// Offline-first-Sync für Listen mit Client-Id (Routinen, geplante Einheiten): Änderungen liegen sofort lokal (pending)
// und werden per idempotentem PUT/DELETE nachgereicht. Nie parallel senden: schnelles Abhaken soll nicht doppelt senden.
import { isApiError, type Api } from './api';

export interface ClientSynced {
  clientId: string;
  updatedAt: string;
  /** Nur lokal: noch nicht synchronisiert. */
  pending?: 'put' | 'delete';
}

export interface ClientSyncOptions<T extends ClientSynced> {
  /** z. B. "/api/routines" */
  path: string;
  items(): T[];
  setItems(items: T[]): void;
  persist(): void;
  api(): Api;
  /** Was per PUT gesendet wird (ohne lokale Felder). */
  body(item: T): unknown;
  /** Direkt vor dem Senden: Eintrag kann vermerken, was unterwegs ist (wird gespeichert, falls die Antwort verloren geht). */
  onSend?(item: T): T;
  /** Server hat `sent` gespeichert, `current` wurde inzwischen weiter geändert: was gilt jetzt als "zuletzt bestätigt"? */
  onAcked?(current: T, sent: T): T;
  /** Server lehnt dauerhaft ab (400/409): Eintrag verwerfen und melden. */
  onRejected(item: T, error: unknown): void;
}

export const isNetworkError = (e: unknown): boolean => isApiError(e) && e.isNetwork;
/** Keine Ablehnung des Inhalts: Server wacht auf, überlastet (5xx, 429) oder Sitzung abgelaufen - Änderung behalten, später erneut. */
export const isTemporaryError = (e: unknown): boolean => isApiError(e) && (e.isRetryable || e.isAuth);

let lastStamp = 0;
/**
 * Zeitstempel für `updatedAt` einer lokalen Änderung, immer größer als der vorige. Daran erkennt der Sync, ob ein Eintrag während
 * des Sendens noch einmal geändert wurde - mit der reinen Uhrzeit wären zwei Änderungen in einer Millisekunde nicht zu unterscheiden.
 */
export function nextStamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp).toISOString();
}

/** Merkt sich, was der Server zuletzt bestätigt hat. `start()` vor jedem GET: liefert, ob ein Eintrag erst danach bestätigt wurde. */
export function createAckLog() {
  const at = new Map<string | number, number>();
  let count = 0;
  return {
    ack(key: string | number) { at.set(key, ++count); },
    start() { const since = count; return (key: string | number) => (at.get(key) ?? 0) > since; },
  };
}

/**
 * Server-Stand übernehmen; lokal Ausstehendes gewinnt. Ebenso alles, was erst NACH dem Start dieses GET bestätigt wurde
 * (`newer`, auch Gelöschtes): Die Antwort kann noch den Stand davor enthalten und würde einen frischen Haken wieder wegnehmen.
 */
export function mergeFresh<T extends { pending?: unknown }>(local: readonly T[], fresh: readonly T[], key: (x: T) => string | number, newer: (key: string | number) => boolean): T[] {
  const kept = local.filter((x) => x.pending || newer(key(x)));
  const ids = new Set(kept.map(key));
  return [...kept, ...fresh.filter((f) => !newer(key(f)) && !ids.has(key(f)))];
}

export function createClientSync<T extends ClientSynced>(o: ClientSyncOptions<T>) {
  let running: Promise<void> | null = null;
  const acks = createAckLog();

  async function merge(api = o.api()): Promise<void> {
    const newer = acks.start();
    const fresh = await api.get<T[]>(o.path);
    o.setItems(mergeFresh(o.items(), fresh, (x) => x.clientId, newer));
  }

  async function run(): Promise<void> {
    let rejected = false;
    const api = o.api(); // einmal: gilt nur für das Konto, dem diese Einträge gehören
    for (const id of o.items().filter((x) => x.pending).map((x) => x.clientId)) {
      let item = o.items().find((x) => x.clientId === id && x.pending);
      if (!item) continue;
      if (o.onSend && item.pending === 'put') {
        const marked = item = o.onSend(item);
        o.setItems(o.items().map((x) => (x.clientId === id ? marked : x)));
        o.persist();
      }
      const sent = item.updatedAt;
      try {
        if (item.pending === 'delete') {
          await api.del(`${o.path}/${id}`);
          acks.ack(id);
          o.setItems(o.items().filter((x) => x.clientId !== id || x.pending !== 'delete'));
        } else {
          const acked = item;
          await api.put(`${o.path}/${id}`, o.body(item));
          acks.ack(id);
          // Inzwischen erneut geändert (z. B. Haken während des Sendens)? Dann bleibt der Eintrag ausstehend
          o.setItems(o.items().map((x) => {
            if (x.clientId !== id) return x;
            const next = o.onAcked ? o.onAcked(x, acked) : x;
            return x.updatedAt === sent && x.pending !== 'delete' ? { ...next, pending: undefined } : next;
          }));
        }
      } catch (e) {
        if (isNetworkError(e)) break;
        if (isTemporaryError(e)) continue;
        // Dauerhaft abgelehnt: lokal behalten wäre ewiges Wiederholen. Danach den Server-Stand holen -
        // eine schon gespeicherte Version (z. B. vor dem Verschieben) kommt so zurück statt zu verschwinden.
        o.setItems(o.items().filter((x) => x.clientId !== id));
        o.onRejected(item, e);
        rejected = true;
      }
    }
    if (rejected) await merge(api).catch((e) => console.warn(`[sync ${o.path}] refetch`, e));
    o.persist();
  }

  /** Ausstehende Änderungen senden; läuft schon ein Durchgang, wird danach noch einmal geprüft. */
  function push(): Promise<void> {
    // Sicher offline: gar nicht erst versuchen. So bleibt unterscheidbar, was der Server womöglich schon kennt (onSend)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return running ?? Promise.resolve();
    if (!running && !o.items().some((x) => x.pending)) return Promise.resolve();
    if (running) return running.then(() => (o.items().some((x) => x.pending) ? push() : undefined));
    const p = run().finally(() => { if (running === p) running = null; });
    running = p;
    return p;
  }

  /**
   * Laden: lokalen Stand lesen, Ausstehendes senden, dann den Server-Stand übernehmen (ausstehende lokale Einträge gewinnen).
   * @returns false, wenn nur der lokale Stand gilt (offline oder Fehler)
   */
  async function pull(): Promise<boolean> {
    try {
      await push();
      await merge();
      o.persist();
      return true;
    } catch (e) {
      if (!isNetworkError(e)) console.warn(`[sync ${o.path}]`, e);
      return false;
    }
  }

  return { push, pull };
}

/** Client-Id wie vom Server erwartet: ^[A-Za-z0-9_-]{8,64}$. */
export function newClientId(prefix: string): string {
  const raw = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 24)}`;
}
