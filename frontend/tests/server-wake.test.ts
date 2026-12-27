// @vitest-environment happy-dom
// Render Free schläft nach 15 min ein und braucht zum Aufwachen etwa eine Minute. Bis dahin antwortet nicht unsere API:
// Anfragen hängen, oder das Gateway schickt 429 («hibernate-rate-limited») bzw. 502/503.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import AuthView from '../src/components/AuthView.vue';
import { useAppStore } from '../src/stores/app';
import { CONSENT_VERSION } from '../src/legal/version';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Reply = () => Response | Promise<Response>;
type Asleep = (init?: RequestInit) => Response | Promise<Response>;

/** Anfrage bleibt hängen, bis die App sie abbricht. */
const hang: Asleep = (init) => new Promise((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); });
const gateway = (status: number): Asleep => () => new Response('', { status });
const loadingPage: Asleep = () => new Response('<!doctype html><title>Loading</title>', { status: 200 });

function server({ wakesAfter = 0, asleep = hang, routes = {} }: { wakesAfter?: number; asleep?: Asleep; routes?: Record<string, Reply> }) {
  const calls: string[] = [];
  const awakeAt = Date.now() + wakesAfter;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    calls.push(key);
    if (Date.now() < awakeAt) return asleep(init);
    if (routes[key]) return routes[key]();
    if (key === 'POST /api/auth/login') return json({ userId: 7, username: 'anna' });
    if (key === 'GET /api/auth/options') return json({ emailEnabled: true });
    if (url.startsWith('/api/workouts/changes')) return json({ workouts: [], deletedIds: [], nextCursor: null, syncToken: 't' });
    return init?.method && init.method !== 'GET' ? json({}) : json([]);
  }));
  return { calls, count: (key: string) => calls.filter((c) => c === key).length };
}

function fillIn() {
  const app = useAppStore();
  app.authForm = { ...app.authForm, username: 'anna', password: 'secret-password' };
  return app;
}

beforeEach(() => { vi.useFakeTimers(); setActivePinia(createPinia()); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('signing in while the server wakes up', () => {
  test.each([['requests hang', hang], ['gateway answers 429', gateway(429)], ['gateway answers 502', gateway(502)], ['gateway shows its loading page', loadingPage]])(
    '%s: one tap is enough, the password is sent once', async (_, asleep) => {
      const { count } = server({ wakesAfter: 50_000, asleep });
      const app = fillIn();
      void app.submitAuth();
      await vi.advanceTimersByTimeAsync(40_000);
      expect(app.authError).toBe('');
      expect(app.authBusy).toBe(true);
      expect(app.serverWaking).toBe(true);
      expect(count('POST /api/auth/login')).toBe(0);

      await vi.advanceTimersByTimeAsync(40_000);
      expect(app.user).toMatchObject({ userId: 7 });
      expect(app.serverWaking).toBe(false);
      expect(count('POST /api/auth/login')).toBe(1);
    });

  test('registering while the server wakes up still sends the consent to health data', async () => {
    const { count } = server({ wakesAfter: 30_000, routes: { 'POST /api/auth/register': () => json({ userId: 8, username: 'anna' }) } });
    const app = fillIn();
    app.setAuthMode('register');
    app.authForm.consent = true;
    void app.submitAuth();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(count('POST /api/auth/register')).toBe(1);
    const sent = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/auth/register')?.[1]?.body;
    expect(JSON.parse(String(sent))).toMatchObject({ username: 'anna', healthConsent: CONSENT_VERSION });
  });

  test('the screen says that the server is waking up', async () => {
    server({ wakesAfter: 60_000 });
    const wrapper = mount(AuthView);
    fillIn();
    await wrapper.get('form').trigger('submit');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(wrapper.get('[data-test=server-waking]').text()).toContain('waking up');
  });

  test('a server that stays away ends in an error, never in endless loading', async () => {
    server({ wakesAfter: Infinity });
    const app = fillIn();
    void app.submitAuth();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(app.authBusy).toBe(false);
    expect(app.serverWaking).toBe(false);
    expect(app.authError).toContain('not responding');
  });

  test('without internet the error comes within seconds', async () => {
    server({ wakesAfter: Infinity, asleep: () => Promise.reject(new TypeError('Failed to fetch')) });
    const app = fillIn();
    void app.submitAuth();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(app.authBusy).toBe(false);
    expect(app.authError).toContain('requires internet');
  });

  test('switching the form while waiting does not sign in anymore', async () => {
    const { count } = server({ wakesAfter: 30_000 });
    const app = fillIn();
    void app.submitAuth();
    await vi.advanceTimersByTimeAsync(10_000);
    app.setAuthMode('register');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(count('POST /api/auth/login')).toBe(0);
    expect(app.user).toBeNull();
    expect(app.authBusy).toBe(false);
  });

  test('an awake server that limits attempts still says so', async () => {
    server({ routes: { 'POST /api/auth/login': () => new Response('', { status: 429 }) } });
    const app = fillIn();
    await app.submitAuth();
    expect(app.authError).toContain('Too many attempts');
  });

  test('the button is free again as soon as the sign-in is done, not after all data has loaded', async () => {
    server({ routes: { 'GET /api/exercises': () => new Promise(() => undefined) } });
    const app = fillIn();
    void app.submitAuth();
    await flushPromises();
    expect(app.user).toMatchObject({ userId: 7 });
    expect(app.authBusy).toBe(false);
  });
});

describe('opening the app while the server wakes up', () => {
  const signedInBefore = () => {
    localStorage.setItem('sprintlog:user', JSON.stringify({ userId: 7, username: 'anna' }));
    localStorage.setItem('sprintlog:7:history', JSON.stringify([{ id: 1, date: '2026-12-20T10:00:00Z', workoutType: 'Gym', sets: [] }]));
  };

  test.each([['429', gateway(429)], ['502', gateway(502)], ['hanging requests', hang]])('%s does not sign the user out and the data is loaded afterwards', async (_, asleep) => {
    signedInBefore();
    const { count } = server({ wakesAfter: 50_000, asleep });
    const app = useAppStore();
    void app.init();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(app.user).toMatchObject({ userId: 7 });
    expect(app.booting).toBe(false);
    expect(localStorage.getItem('sprintlog:7:history')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(app.user).toMatchObject({ userId: 7 });
    expect(app.online).toBe(true);
    expect(count('GET /api/exercises')).toBeGreaterThan(0);
  });

  test('an expired session still leads to the sign-in screen', async () => {
    signedInBefore();
    server({ routes: { 'POST /api/auth/refresh': () => json({ title: 'Session expired.' }, 401) } });
    const app = useAppStore();
    void app.init();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(app.user).toBeNull();
  });
});
