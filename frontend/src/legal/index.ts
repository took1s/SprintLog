// Rechtstexte: eine Quelle für das Fenster in der App (LegalSheet) und die öffentlichen Seiten (build/legal-pages.ts).
import { de } from './de';
import { en } from './en';
import { ru } from './ru';
import { OPERATOR, type Operator } from './operator';

export const LEGAL_DOCS = ['privacy', 'imprint', 'delete'] as const;
export type LegalDocId = (typeof LEGAL_DOCS)[number];
export const LEGAL_LOCALES = ['de', 'en', 'ru'] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];

export interface LegalSection { title: string; text?: string[]; list?: string[] }
export interface LegalDoc { title: string; sections: LegalSection[] }
export interface LegalTexts {
  draft: string;
  /** Platzhalter für Angaben, die in operator.ts noch fehlen. */
  missing: Record<Exclude<keyof Operator, 'draft'>, string>;
  docs: Record<LegalDocId, LegalDoc>;
}

const TEXTS: Record<LegalLocale, LegalTexts> = { de, en, ru };

export const legalPath = (doc: LegalDocId, locale: LegalLocale) => `/legal/${doc}.${locale}.html`;

/** Text mit eingesetzten Betreiber-Angaben; Fehlendes steht als [Platzhalter] da. */
export function legalDoc(id: LegalDocId, locale: LegalLocale, operator: Operator = OPERATOR): LegalDoc & { draft: string | null } {
  const texts = TEXTS[locale];
  const fill = (s: string) => s.replace(/\{(name|address|email|region|logDays)\}/g, (_, k: keyof LegalTexts['missing']) => operator[k] ?? `[${texts.missing[k]}]`);
  const doc = texts.docs[id];
  return {
    draft: operator.draft ? texts.draft : null,
    title: doc.title,
    sections: doc.sections.map((s) => ({ title: s.title, text: s.text?.map(fill), list: s.list?.map(fill) })),
  };
}
