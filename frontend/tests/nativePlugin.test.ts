// @vitest-environment happy-dom
// Eigene Plugins der App mit der echten Capacitor-Brücke: der Aufruf muss beim iPhone-Code ankommen, statt zu hängen.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

type Win = { Capacitor?: unknown; webkit?: unknown };
let native: string[];

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  setActivePinia(createPinia());
  native = [];
  const plugin = (name: string, ...methods: string[]) => ({ name, methods: methods.map((m) => ({ name: m, rtype: m === 'addListener' ? 'callback' : 'promise' })) });
  const w = window as unknown as Win;
  w.webkit = { messageHandlers: { bridge: {} } }; // daran erkennt Capacitor iOS
  w.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    PluginHeaders: [plugin('AudioDuck', 'duck', 'release'), plugin('AppIcon', 'getName', 'setName'), plugin('Health', 'isAvailable'), plugin('WidgetBridge', 'update', 'clear'),
      plugin('Preferences', 'get', 'set', 'remove'), plugin('LocalNotifications', 'checkPermissions', 'getPending', 'cancel', 'schedule', 'addListener')],
    nativeCallback: () => 'id',
    nativePromise: (name: string, method: string) => {
      native.push(`${name}.${method}`);
      return Promise.resolve({ available: true, supported: true, name: null, changed: true, value: 'token', display: 'granted', notifications: [] });
    },
  };
});
afterEach(() => {
  const w = window as unknown as Win;
  delete w.Capacitor;
  delete w.webkit;
});

const settles = (p: Promise<unknown>) => Promise.race([p.then(() => 'fertig'), new Promise((r) => setTimeout(r, 1500, 'hängt'))]);

test.each([
  ['Musik leiser', 'AudioDuck.duck', () => import('../src/lib/signals').then((m) => m.duck)],
  ['App-Symbol', 'AppIcon.getName', () => import('../src/lib/appIcon').then((m) => () => m.applyAppIcon())],
  ['Widget leeren', 'WidgetBridge.clear', () => import('../src/stores/widget').then((m) => m.clearWidget)],
])('%s kommt in der iPhone-App an', async (_name, call, load) => {
  const run = await load(); // Laden zählt nicht zur Wartezeit
  expect(await settles(run())).toBe('fertig');
  expect(native).toContain(call);
});

test('Apple Health wird erkannt', async () => {
  const { useHealthStore } = await import('../src/stores/health');
  const health = useHealthStore();
  expect(await settles(health.detect())).toBe('fertig');
  expect(health.available).toBe(true);
});

// Ohne diesen Schritt startet die App nicht: init() wartet auf die gespeicherte Anmeldung.
test('gespeicherte Anmeldung wird beim Start gelesen', async () => {
  const { loadNativeSession, nativeSession } = await import('../src/lib/native');
  expect(await settles(loadNativeSession())).toBe('fertig');
  expect(nativeSession.hasSession).toBe(true);
  expect(await settles(nativeSession.save('a', 'b'))).toBe('fertig');
  expect(native).toEqual(['Preferences.get', 'Preferences.get', 'Preferences.set', 'Preferences.set']);
});

test('Erinnerungen fragen die Erlaubnis in der App ab', async () => {
  const { useRemindersStore } = await import('../src/stores/reminders');
  const reminders = useRemindersStore();
  expect(await settles(reminders.start())).toBe('fertig');
  expect(native).toContain('LocalNotifications.checkPermissions');
});
