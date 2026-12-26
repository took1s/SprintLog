// @vitest-environment happy-dom
// Einwilligungen: ohne Zustimmung geht nichts an die KI; ohne Netz, langsamer Server, zwei Geräte, Kontowechsel.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { useAiStore } from '../src/stores/ai';
import { useConsentStore } from '../src/stores/consent';
import { userKeys } from '../src/lib/storage';
import { countUnsent, keepOnlyUnsent } from '../src/lib/unsent';
import { CONSENT_VERSION } from '../src/legal/version';
import { LEGAL_DOCS, LEGAL_LOCALES, legalDoc } from '../src/legal';
import { OPERATOR } from '../src/legal/operator';
import { legalWarning, renderLegalPage } from '../build/legal-pages';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Call = { method: string; url: string; body: unknown };
type Info = { version: string; grantedAt: string } | null;
let calls: Call[];
let server: { health: Info; ai: Info };
let respond: (c: Call) => Response | Promise<Response>;
const info = (version = CONSENT_VERSION): Info => ({ version, grantedAt: '2026-12-25T10:00:00Z' });

/** Server wie ConsentEndpoints. */
function backend(c: Call): Response {
  const kind = /consents\/(health|ai)$/.exec(c.url)?.[1] as 'health' | 'ai' | undefined;
  if (kind) server[kind] = (c.body as { granted: boolean }).granted ? info() : null;
  if (c.url.includes('/consents')) return json(server);
  if (c.url.includes('/ai/ask')) return server.ai ? json({ answer: 'ok', remaining: 5 }) : json({ title: 'ai_consent' }, 403);
  return json({});
}
const aiCalls = () => calls.filter((c) => c.url.includes('/api/ai/ask'));

function signedIn(userId = 7) {
  const app = useAppStore();
  app.user = { userId, username: 'tester' };
  const consent = useConsentStore();
  consent.hydrate();
  return { app, consent, ai: useAiStore() };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  calls = [];
  server = { health: null, ai: null };
  respond = backend;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) as unknown : null };
    calls.push(c);
    return respond(c);
  }));
});

describe('KI-Coach', () => {
  test('fragt vor der ersten Anfrage; ein Nein sendet nichts, ein Ja schickt die Frage ab', async () => {
    const { ai, consent } = signedIn();
    void ai.ask('Was heute?');
    await flushPromises();
    expect(consent.ai.open).toBe(true);
    expect(aiCalls()).toHaveLength(0);
    consent.declineAi();
    await flushPromises();
    expect(ai.error).toBe('ai_consent');
    expect(aiCalls()).toHaveLength(0);

    void ai.retry();
    await flushPromises();
    await consent.grantAi();
    await flushPromises();
    expect(aiCalls()).toHaveLength(1);
    expect(ai.messages.at(-1)?.content).toBe('ok');
  });

  test('auf einem anderen Gerät schon erlaubt: keine zweite Frage', async () => {
    const { ai, consent } = signedIn();
    server.ai = info();
    await ai.ask('Was heute?');
    expect(consent.ai.open).toBe(false);
    expect(aiCalls()).toHaveLength(1);
  });

  test('auf einem anderen Gerät widerrufen: Server lehnt ab, beim nächsten Mal wird neu gefragt', async () => {
    const { ai, consent } = signedIn();
    server.ai = info();
    await consent.load();
    server.ai = null;
    await ai.ask('Was heute?');
    expect(ai.error).toBe('ai_consent');
    expect(consent.aiGranted).toBe(false);
  });

  test('Widerruf ohne Netz sperrt sofort und kommt später beim Server an', async () => {
    const { consent } = signedIn();
    server.ai = info();
    await consent.load();
    respond = () => { throw new TypeError('offline'); };
    await consent.withdrawAi();
    expect(consent.aiGranted).toBe(false);
    // App neu gestartet, Server noch auf "erlaubt": bleibt gesperrt, Widerruf wird nachgereicht
    consent.hydrate();
    expect(consent.aiGranted).toBe(false);
    respond = backend;
    useAppStore().online = true;
    await consent.load();
    expect(server.ai).toBeNull();
    expect(consent.state.pendingAiOff).toBe(false);
  });

  test('Widerruf ohne Netz zählt als nicht gesendet und übersteht das Abmelden', async () => {
    const { app, consent } = signedIn();
    const k = userKeys(7);
    server.ai = info();
    await consent.load();
    expect([app.unsentCount, countUnsent(k)]).toEqual([0, 0]);
    respond = () => { throw new TypeError('offline'); };
    await consent.withdrawAi();
    expect([app.unsentCount, countUnsent(k)]).toEqual([1, 1]); // Kopf und Warnung beim Abmelden
    keepOnlyUnsent(k);
    consent.clear();
    expect(app.unsentCount).toBe(0);
    consent.hydrate();
    app.online = true;
    respond = backend;
    await consent.load();
    expect(server.ai).toBeNull();
    expect([app.unsentCount, countUnsent(k)]).toEqual([0, 0]);
  });

  test('Kontowechsel, während die Frage offen ist: nichts wird gesendet', async () => {
    const { app, ai, consent } = signedIn();
    void ai.ask('Was heute?');
    await flushPromises();
    consent.clear();
    app.user = { userId: 8, username: 'other' };
    await flushPromises();
    expect(aiCalls()).toHaveLength(0);
    expect(consent.ai.open).toBe(false);
  });
});

describe('Gesundheitsdaten', () => {
  test('gefragt wird nur, wenn der Server sicher keine Einwilligung hat - nie ohne Netz', async () => {
    const { consent } = signedIn();
    respond = () => { throw new TypeError('offline'); };
    await consent.load();
    expect(consent.askHealth).toBe(false);
    useAppStore().online = true;
    respond = backend;
    await consent.load();
    expect(consent.askHealth).toBe(true);
  });

  test('neue Textfassung fragt einmal neu', async () => {
    const { consent } = signedIn();
    server.health = info('2020-01-01');
    await consent.load();
    expect(consent.askHealth).toBe(true);
    consent.grantHealth();
    await flushPromises();
    expect(consent.askHealth).toBe(false);
    expect(server.health?.version).toBe(CONSENT_VERSION);
  });

  test('Zustimmung ohne Netz gilt sofort und wird nachgereicht', async () => {
    const { consent } = signedIn();
    await consent.load();
    respond = () => { throw new TypeError('offline'); };
    consent.grantHealth();
    await flushPromises();
    expect(consent.askHealth).toBe(false);
    respond = backend;
    useAppStore().online = true;
    await consent.load();
    expect(server.health).not.toBeNull();
    expect(consent.state.pendingHealth).toBe(false);
  });

  test('langsame alte Antwort überschreibt die Zustimmung nicht', async () => {
    const { consent } = signedIn();
    await consent.load();
    let release!: (r: Response) => void;
    respond = (c) => (c.method === 'GET' ? new Promise<Response>((r) => { release = r; }) : backend(c));
    const loading = consent.load();
    await flushPromises();
    consent.grantHealth();
    release(json({ health: null, ai: null }));
    await loading;
    await flushPromises();
    expect(consent.askHealth).toBe(false);
  });
});

describe('Rechtstexte', () => {
  test('alle Sprachen haben dieselben Abschnitte und Punkte', () => {
    for (const id of LEGAL_DOCS) {
      const shape = LEGAL_LOCALES.map((l) => legalDoc(id, l).sections.map((s) => [s.list?.length ?? 0, s.text?.length ?? 0]));
      expect(shape[1], id).toEqual(shape[0]);
      expect(shape[2], id).toEqual(shape[0]);
    }
  });

  test('fehlende Angaben sind sichtbar, ausgefüllte werden eingesetzt', () => {
    const text = (o: typeof OPERATOR) => JSON.stringify(legalDoc('imprint', 'de', o));
    expect(text({ ...OPERATOR, name: null })).toContain('[Name eintragen]');
    expect(text({ ...OPERATOR, name: 'Max Muster' })).toContain('Max Muster');
    for (const l of LEGAL_LOCALES) expect(JSON.stringify(legalDoc('privacy', l))).not.toMatch(/\{\w+\}/);
  });

  test('ohne Entwurf-Vermerk dürfen keine Angaben fehlen', () => {
    const missing = Object.values(OPERATOR).some((v) => v === null);
    expect(OPERATOR.draft || !missing).toBe(true);
  });

  test('ein Entwurf geht nicht unbemerkt raus: Hinweis auf jeder Seite, Warnung im Build', () => {
    const open = { draft: true, name: null, address: null, email: null, region: null, logDays: null };
    const full = { draft: false, name: 'N', address: 'A', email: 'E', region: 'R', logDays: '7' };
    expect(legalWarning(open)).toContain('name, address, email');
    expect(legalWarning({ ...full, email: null })).toContain('email');
    expect(legalWarning({ ...full, draft: true })).not.toBeNull();
    expect(legalWarning(full)).toBeNull();
    for (const id of LEGAL_DOCS) for (const l of LEGAL_LOCALES) {
      expect(renderLegalPage(id, l).includes('class="draft"')).toBe(OPERATOR.draft);
      expect(renderLegalPage(id, l).includes('noindex')).toBe(OPERATOR.draft);
    }
  });

  test('öffentliche Seiten kommen ohne Skript und Inline-Stil aus (CSP)', () => {
    for (const id of LEGAL_DOCS) for (const l of LEGAL_LOCALES) {
      const html = renderLegalPage(id, l);
      expect(html).toContain(`<html lang="${l}">`);
      expect(html).not.toMatch(/<script|style=|<style/);
    }
  });
});
