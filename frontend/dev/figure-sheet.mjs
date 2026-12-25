// Kontaktbogen der Übungsanimationen: rendert jede Bewegung in mehreren Phasen als PNG, zum Prüfen mit den Augen.
//   node frontend/dev/figure-sheet.mjs <Zielordner> [bewegung,bewegung | id:47,id:48]
// Ohne Filter: alle Bewegungen, mehrere Seiten. Browser: CHROMIUM_PATH oder das installierte Chrome.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const out = resolve(process.argv[2] ?? 'figure-sheets');
const filter = process.argv[3]?.split(',');
mkdirSync(out, { recursive: true });

// Browser parallel starten; Vite nur als TypeScript-Lader (ohne Plugins, Dateiüberwachung und Vorab-Bündelung)
const launching = chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
const vite = await createServer({ configFile: false, root: 'frontend', css: { postcss: {} }, server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom', logLevel: 'error' });
const [{ MOTIONS, EXERCISE_MOTION, renderFigureSvg }, { en }] = await Promise.all([vite.ssrLoadModule('/src/lib/figure.ts'), vite.ssrLoadModule('/src/i18n/en.ts')]);
await vite.close();

const idsOf = (key) => Object.entries(EXERCISE_MOTION).filter(([, m]) => m === key).map(([id]) => id);
const keys = filter
  ? [...new Set(filter.map((f) => (f.startsWith('id:') ? EXERCISE_MOTION[f.slice(3)] : f)))]
  : Object.keys(MOTIONS);
const PHASES = 6;
const PER_PAGE = 12;

const css = `body{margin:8px;font:12px sans-serif;background:#fff;color:#111}.row{display:flex;align-items:center;border-bottom:1px solid #ccc}
.name{width:210px}.name b{font-size:15px}.row svg{width:176px;height:160px}
.fx-limb,.fx-torso{stroke:#222;stroke-width:6;stroke-linecap:round}.fx-torso{stroke-width:9}.fx-far{stroke:#aaa}
.fx-head{fill:#222}.fx-joint{fill:#fff}.fx-ground,.fx-gear-line{stroke:#888;stroke-width:2}.fx-shadow{fill:#0002}
.fx-gear{fill:#9ab}.fx-gear-soft{fill:#dde}.fx-bar{stroke:#567;stroke-width:4}.fx-cable{stroke:#c60;stroke-width:1.5}.fx-cable-thick{stroke:#c60;stroke-width:4}
.fx-plate,.fx-db{fill:#2a7}.fx-hub{fill:#fff;stroke:#2a7}.fx-ball,.fx-cone{fill:#e80}.fx-wheel{fill:none;stroke:#567;stroke-width:3}`;

const browser = await launching;
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
for (let i = 0; i < keys.length; i += PER_PAGE) {
  const rows = keys.slice(i, i + PER_PAGE).map((key) => `<div class="row"><div class="name"><b>${key}</b><br>${idsOf(key).map((id) => `${id} ${en.exercises[id]}`).join('<br>')}</div>${
    Array.from({ length: PHASES }, (_, p) => renderFigureSvg(key, p / PHASES)).join('')}</div>`).join('');
  await page.setContent(`<style>${css}</style>${rows}`);
  const file = join(out, `sheet-${String(i / PER_PAGE + 1).padStart(2, '0')}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(file);
}
await browser.close();
