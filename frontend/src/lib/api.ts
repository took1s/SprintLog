// Dünner fetch-Wrapper: JSON, einheitliche Fehler (RFC 7807 ProblemDetails), Cookie-Sitzung mit automatischem Refresh.
//
// Die Sitzung liegt in httpOnly-Cookies (Access-Token 15 min, Refresh-Token 30 Tage) - JavaScript sieht keine Tokens.
// Jeder Request trägt "X-Requested-With: SprintLog": Daran erkennt die API die Browser-App, und schreibende
// Requests mit Cookie werden nur mit diesem Header akzeptiert (CSRF-Schutz).
//
// iPhone-App (Capacitor): eigener Origin -> absolute URLs, Bearer-Token, Refresh-Token im Body (siehe lib/native.ts).

import { t } from '../i18n';
import { apiUrl, isNative, nativePlatform, nativeSession } from './native';

export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  readonly status: number;
  readonly fields: FieldErrors;

  constructor(status: number, message: string, fields: FieldErrors = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;   // 0 = keine Verbindung
    this.fields = fields;   // { username: ['...'] }
  }

  get isNetwork() { return this.status === 0; }
  get isAuth() { return this.status === 401; }
  /** Lohnt sich ein erneuter Versuch später? (Netzwerk, Serverfehler, Rate Limit) */
  get isRetryable() { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500; }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

export const CLIENT_HEADER = Object.freeze({ 'X-Requested-With': 'SprintLog', 'X-Client-Version': __APP_VERSION__ });

/** Header je nach Umgebung: Browser-App (Cookie-Sitzung) oder native App (Bearer-Token). */
export function clientHeaders(): Record<string, string> {
  if (!isNative()) return { ...CLIENT_HEADER };
  const headers: Record<string, string> = { 'X-SprintLog-Client': nativePlatform(), 'X-Client-Version': __APP_VERSION__ };
  if (nativeSession.accessToken) headers.Authorization = `Bearer ${nativeSession.accessToken}`;
  return headers;
}

async function parseError(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status})`;
  let fields: FieldErrors = {};
  try {
    const body = await response.json() as { errors?: FieldErrors; title?: string; detail?: string; message?: string };
    if (body?.errors && typeof body.errors === 'object') {
      fields = body.errors;
      const first = Object.values(body.errors).flat()[0];
      message = first || body.title || message;
    } else if (body?.title || body?.detail || body?.message) {
      message = body.detail && body.title ? `${body.title} ${body.detail}` : body.title || body.detail || body.message || message;
    }
  } catch { /* kein JSON */ }
  // KI-Tageskontingent (Code "ai_quota") nicht mit dem allgemeinen Rate-Limit verwechseln
  if (response.status === 429 && !message.startsWith('ai_')) message = t('common.tooManyAttempts');
  return new ApiError(response.status, message, fields);
}

export interface Api {
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  put<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  del<T = unknown>(path: string, body?: unknown): Promise<T>;
  /** Access-Token per Refresh-Cookie erneuern (Rotation). false = Sitzung ungültig; wirft ApiError(0) ohne Verbindung, sonst einen ApiError mit isRetryable (Server wacht auf, Rotations-Konflikt). */
  refreshSession(): Promise<boolean>;
}

export interface ApiOptions {
  /** Sitzung abgelaufen und Refresh fehlgeschlagen -> neu anmelden. */
  onUnauthorized?: () => void;
  /** Nur für den Übergang: Token einer älteren App-Version (localStorage) - wird beim Refresh gegen Cookies getauscht. */
  getLegacyToken?: () => string | null;
  onLegacyTokenUsed?: () => void;
  timeoutMs?: number;
  /** Kennung der aktuellen Anmeldung. Ändert sie sich während einer Anfrage, gehört die Antwort nicht mehr hierher. */
  account?: () => unknown;
  /** Native App: Tokens im Body statt Cookies (Standard: automatisch erkannt). */
  native?: NativeTokens;
}

/** Token-Speicher der nativen App (in Tests ersetzbar). */
export interface NativeTokens {
  readonly refreshToken: string | null;
  save(access: string, refresh: string): Promise<void>;
}

type TokenBody = { token?: string | null; refreshToken?: string | null };

/** Antworten von Login/Registrierung/Refresh enthalten in der App neue Tokens -> sofort speichern. */
async function captureTokens(native: NativeTokens | undefined, response: Response): Promise<void> {
  if (!native || !response.ok || response.status === 204) return;
  try {
    const body = JSON.parse(await response.clone().text()) as TokenBody | null;
    if (body?.token && body.refreshToken) await native.save(body.token, body.refreshToken);
  } catch { /* kein JSON */ }
}

/** Endpunkte, bei denen ein 401 eine echte Antwort ist (falsches Passwort usw.) und kein abgelaufener Access-Token. */
const NO_REFRESH = /^\/api\/auth\/(login|register|refresh|logout|recover|reset-password|forgot-password|email\/verify|options)\b/;

/** Wartezeiten zwischen erneuten Refresh-Versuchen nach 409. */
export const REFRESH_RACE_DELAYS = [300, 800, 1500] as const;

/** Obergrenze für KI-Anfragen (Render-Kaltstart + mehrere Modell-Aufrufe + lange, fortgesetzte Antworten). */
export const AI_TIMEOUT_MS = 300_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Inzwischen abgemeldet oder anderes Konto: wie ein vorübergehender Fehler, damit Ausstehendes erhalten bleibt. */
const accountChanged = () => new ApiError(503, t('auth.errors.sessionExpired'));

/**
 * API für das gerade angemeldete Konto. Nach Abmelden oder Kontowechsel sendet sie nichts mehr und verwirft späte Antworten.
 * Wer mehrere Anfragen nacheinander schickt, holt sie EINMAL vor der Schleife - sonst ginge der Rest an das neue Konto.
 */
export function forAccount(api: Api, account: () => unknown): Api {
  const owner = account();
  const check = () => { if (account() !== owner) throw accountChanged(); };
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    check();
    try {
      const result = await run();
      check();
      return result;
    } catch (e) {
      check();
      throw e;
    }
  };
  return {
    get: (path) => guard(() => api.get(path)),
    post: (path, body) => guard(() => api.post(path, body)),
    put: (path, body) => guard(() => api.put(path, body)),
    patch: (path, body) => guard(() => api.patch(path, body)),
    del: (path, body) => guard(() => api.del(path, body)),
    refreshSession: () => guard(() => api.refreshSession()),
  };
}

export function createApi({ onUnauthorized, getLegacyToken, onLegacyTokenUsed, timeoutMs = 15000, account, native = isNative() ? nativeSession : undefined }: ApiOptions = {}): Api {
  async function send(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json', ...clientHeaders(), ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    // KI-Antworten (Analyse, Pläne mit mehreren Werkzeug-Aufrufen) brauchen deutlich länger als normale Requests
    const ai = path.startsWith('/api/ai/');
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, ai ? Math.max(timeoutMs, AI_TIMEOUT_MS) : timeoutMs);
    try {
      const response = await fetch(apiUrl(path), {
        method,
        headers,
        // App: keine Cookies (Bearer-Token); Browser: Cookies nur für den eigenen Origin
        credentials: native ? 'omit' : 'same-origin',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      // Body noch INNERHALB des Timeouts lesen: Bricht die Verbindung mitten in der Antwort ab
      // (Funkloch, iOS friert die WebView ein), hinge response.text() sonst ewig - und mit ihm die Sync-Queue.
      return await buffered(response);
    } catch {
      // KI zu langsam ist kein Verbindungsfehler: nicht automatisch wiederholen (sonst nochmal minutenlang warten)
      if (ai && timedOut) throw new ApiError(408, 'ai_timeout');
      throw new ApiError(0, t('common.noConnection'));
    } finally {
      clearTimeout(timer);
    }
  }

  async function read<T>(response: Response): Promise<T> {
    if (!response.ok) throw await parseError(response);
    if (response.status === 204) return null as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  return createRefreshingApi(send, read, { onUnauthorized, getLegacyToken, onLegacyTokenUsed, native, account });
}

const NULL_BODY = new Set([101, 204, 205, 304]);

/** Antwort vollständig lesen und als neue Response zurückgeben (der Body ist danach sofort verfügbar). */
async function buffered(response: Response): Promise<Response> {
  const text = await response.text();
  return new Response(NULL_BODY.has(response.status) ? null : text, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

type Send = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Response>;
type Read = <T>(response: Response) => Promise<T>;

/** Refresh-Logik getrennt vom Transport -> mit gefälschtem fetch unit-testbar. */
export function createRefreshingApi(send: Send, read: Read, { onUnauthorized, getLegacyToken, onLegacyTokenUsed, native, account }: ApiOptions): Api {
  // Mehrere gleichzeitige 401 lösen genau einen Refresh aus.
  let refreshing: Promise<boolean> | null = null;

  /**
   * Nur 401 heißt «Sitzung abgelaufen». Wacht der Server gerade auf, antwortet das Gateway davor mit 429 oder 502/503 -
   * das darf niemanden abmelden (dabei verschwände auch der Verlauf vom Gerät).
   */
  function renewed(response: Response): boolean {
    if (response.ok) return true;
    if (response.status === 401) return false;
    throw new ApiError(response.status >= 500 || response.status === 429 ? response.status : 503, t('common.noConnection'));
  }

  async function refreshOnce(): Promise<boolean> {
    if (native) {
      // App: Refresh-Token aus dem App-Speicher im Body schicken, neue Tokens aus der Antwort übernehmen.
      if (!native.refreshToken) return false;
      const response = await send('POST', '/api/auth/refresh', { refreshToken: native.refreshToken });
      await captureTokens(native, response);
      return renewed(response);
    }
    const legacy = getLegacyToken?.();
    const headers: Record<string, string> = legacy ? { Authorization: `Bearer ${legacy}` } : {};
    let response = await send('POST', '/api/auth/refresh', undefined, headers);
    // 409 = ein anderer Tab rotiert gerade (ältere Server-Versionen). Kurz warten und erneut versuchen.
    for (const delay of REFRESH_RACE_DELAYS) {
      if (response.status !== 409) break;
      await sleep(delay);
      response = await send('POST', '/api/auth/refresh');
    }
    // Immer noch 409: Die Sitzung ist NICHT abgelaufen - nicht abmelden, sondern später erneut versuchen.
    if (response.status === 409) throw new ApiError(503, t('common.sessionBusy'));
    if (response.ok && legacy) onLegacyTokenUsed?.();
    return renewed(response);
  }

  function refresh(): Promise<boolean> {
    refreshing ??= refreshOnce().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const owner = account?.();
    const check = () => { if (account?.() !== owner) throw accountChanged(); };
    let response = await send(method, path, body);
    if (response.status === 401 && !NO_REFRESH.test(path)) {
      check(); // nicht mit den Cookies eines anderen Kontos wiederholen und dieses nicht abmelden
      const refreshed = await refresh();
      check();
      if (refreshed) response = await send(method, path, body);
      check();
      if (response.status === 401) onUnauthorized?.();
    }
    // App: Login, Registrierung, Passwort-Reset usw. liefern neue Tokens -> übernehmen
    if (native && path.startsWith('/api/auth/')) await captureTokens(native, response);
    return read<T>(response);
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body),
    put: (path, body) => request('PUT', path, body),
    patch: (path, body) => request('PATCH', path, body),
    del: (path, body) => request('DELETE', path, body),
    refreshSession: refresh,
  };
}
