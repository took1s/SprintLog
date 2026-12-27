// Vite-Plugin: öffentliche Rechtsseiten als statisches HTML (/legal/privacy.de.html ...). Ohne Anmeldung und ohne
// JavaScript lesbar - App Store und Google Play verlangen eine feste Adresse. Texte: src/legal.

import type { Plugin } from 'vite';
import { LEGAL_DOCS, LEGAL_LOCALES, legalDoc, legalPath, type LegalDocId, type LegalLocale } from '../src/legal';
import { OPERATOR, type Operator } from '../src/legal/operator';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LANGUAGE = { de: 'Deutsch', en: 'English', ru: 'Русский' } as const;

export function renderLegalPage(id: LegalDocId, locale: LegalLocale): string {
  const doc = legalDoc(id, locale);
  const link = (d: LegalDocId, l: LegalLocale, label: string) =>
    d === id && l === locale ? `<strong>${esc(label)}</strong>` : `<a href="${legalPath(d, l)}">${esc(label)}</a>`;
  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${doc.draft ? '<meta name="robots" content="noindex">\n' : ''}<title>${esc(doc.title)} - SprintLog</title>
<link rel="stylesheet" href="/legal.css">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
</head>
<body>
<header><a href="/">SprintLog</a><nav>${LEGAL_LOCALES.map((l) => link(id, l, LANGUAGE[l])).join(' ')}</nav></header>
<main>
<h1>${esc(doc.title)}</h1>
${doc.draft ? `<p class="draft">${esc(doc.draft)}</p>\n` : ''}${doc.sections.map((s) => [
    `<h2>${esc(s.title)}</h2>`,
    s.list ? `<ul>${s.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '',
    ...(s.text ?? []).map((x) => `<p>${esc(x)}</p>`),
  ].filter(Boolean).join('\n')).join('\n')}
</main>
<footer>${LEGAL_DOCS.map((d) => link(d, locale, legalDoc(d, locale).title)).join(' ')}</footer>
</body>
</html>
`;
}

/** Was vor der Veröffentlichung noch fehlt; null = alles ausgefüllt und freigegeben. */
export function legalWarning(o: Operator = OPERATOR): string | null {
  const missing = Object.entries(o).filter(([, v]) => v === null).map(([k]) => k);
  if (!o.draft && !missing.length) return null;
  return `Impressum und Datenschutz sind noch ein Entwurf (frontend/src/legal/operator.ts)${missing.length ? `, es fehlen: ${missing.join(', ')}` : ''}. Nutzer sehen den Entwurf-Hinweis.`;
}

export function legalPages(): Plugin {
  const pages = LEGAL_DOCS.flatMap((d) => LEGAL_LOCALES.map((l) => [legalPath(d, l), () => renderLegalPage(d, l)] as const));
  return {
    name: 'sprintlog-legal-pages',
    generateBundle() {
      const warning = legalWarning();
      // In GitHub Actions als gelber Hinweis am Lauf, damit ein Entwurf nicht unbemerkt ausgeliefert wird
      if (warning) console.warn(process.env.GITHUB_ACTIONS ? `::warning title=Rechtstexte::${warning}` : warning);
      for (const [path, render] of pages) this.emitFile({ type: 'asset', fileName: path.slice(1), source: render() });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = pages.find(([path]) => path === req.url?.split('?')[0]);
        if (!page) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(page[1]());
      });
    },
  };
}
