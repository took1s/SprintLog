// Spricht über die Entwickler-Schnittstelle der WebView mit der laufenden Debug-App (Port per "adb forward").
// Aufruf: node android_page.mjs wait|open|state|errors
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 9222;
const mode = process.argv[2];

async function connect() {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = pages.find((p) => p.type === 'page');
  if (!page) throw new Error('keine Seite');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('WebSocket')); });
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } else events.push(d);
  };
  const send = (method, params = {}) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result.result.value;
  };
  return { run, send, events, close: () => ws.close() };
}

const STATE = `({
  url: location.href, native: window.Capacitor?.getPlatform?.(), back: typeof window.sprintlogBack,
  text: document.body.innerText.slice(0, 200), fields: document.querySelectorAll('input').length,
  dialogs: document.querySelectorAll('[aria-modal="true"]').length,
  webview: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0], width: innerWidth, height: innerHeight,
  overflow: document.documentElement.scrollWidth - innerWidth, headerTop: Math.round(document.querySelector('header')?.getBoundingClientRect().top ?? -1),
  safeTop: getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top'),
  background: getComputedStyle(document.body).backgroundColor,
})`;

let last = 'nicht erreichbar';
for (let i = 0; i < (mode === 'wait' ? 40 : 3); i++) {
  try {
    const page = await connect();
    if (mode === 'errors') {
      // Log.enable liefert auch die Meldungen, die vor dem Verbinden kamen
      await page.send('Runtime.enable'); await page.send('Log.enable'); await sleep(500);
      for (const e of page.events) {
        if (e.method === 'Log.entryAdded') console.log(e.params.entry.level, e.params.entry.text, e.params.entry.url ?? '');
        if (e.method === 'Runtime.exceptionThrown') console.log('exception', JSON.stringify(e.params.exceptionDetails).slice(0, 600));
        if (e.method === 'Runtime.consoleAPICalled') console.log('console', e.params.type, e.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
      }
      process.exit(0);
    }
    // Testfenster: prüft den ganzen Weg Zurück-Taste -> MainActivity -> Web-App -> Escape
    if (mode === 'open') await page.run(`{ const d = document.createElement('div'); d.setAttribute('aria-modal', 'true'); d.id = 'smoke'; d.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.remove(); }); document.body.append(d); }`);
    const state = await page.run(STATE);
    page.close();
    last = JSON.stringify(state);
    if (mode !== 'wait' || (state.fields > 0 && state.native === 'android' && state.back === 'function')) { console.log(last); process.exit(0); }
  } catch (e) { last = String(e); }
  await sleep(3000);
}
console.log(last);
process.exit(1);
