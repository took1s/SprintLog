// Wie schwer war der Satz? Gespeichert wird IMMER RPE - hier steht nur, wie es angezeigt und abgefragt wird.
//  words: "wie viele Wdh. wären noch gegangen?" (Standard) · rpe / rir: Fachbegriffe, in den Einstellungen einschaltbar.
import { ref } from 'vue';
import { t } from '@/i18n';
import { formatNumber } from './format';

export type EffortScale = 'words' | 'rpe' | 'rir';
/** Aktuelle Anzeige, gesetzt vom App-Store aus den Einstellungen (so brauchen Text-Helfer keinen Store). */
export const effortScale = ref<EffortScale>('rpe');

export const SET_RPE: readonly number[] = Object.freeze([6, 7, 7.5, 8, 8.5, 9, 9.5, 10]);
const WORD_RPE: readonly number[] = Object.freeze([6, 7, 8, 9, 10]);

/** Auswahl im Satz-Dialog. */
export const effortOptions = () => (effortScale.value === 'words' ? WORD_RPE : SET_RPE);
/** Schnellwahl unter dem Satz: in Fachbegriffen erst ab RPE 7 (darunter ist kein Arbeitssatz). */
export const quickOptions = () => (effortScale.value === 'words' ? WORD_RPE : SET_RPE.filter((r) => r >= 7));

/** RIR (Wdh. in Reserve) <-> RPE: RIR 2 = RPE 8. */
export const rpeToRir = (rpe: number) => Math.max(0, 10 - rpe);

/** Reserve in ganzen Wiederholungen: "2", bei halben Werten "1-2", ab vier "4+". */
export function repsLeft(rpe: number): string {
  const left = rpeToRir(rpe);
  if (left >= 4) return '4+';
  return Number.isInteger(left) ? String(left) : `${Math.floor(left)}-${Math.ceil(left)}`;
}

/** Beschriftung einer Auswahl-Taste. */
export const optionLabel = (rpe: number) => (effortScale.value === 'words' ? repsLeft(rpe) : formatNumber(effortScale.value === 'rir' ? rpeToRir(rpe) : rpe, 1));

/** Ganzer Satz zur Auswahl: "Schwer, aber 2 Wdh. wären noch gegangen". */
export function effortSentence(rpe: number): string {
  const step = Math.min(10, Math.max(6, Math.floor(rpe))) as 6 | 7 | 8 | 9 | 10;
  return t(`effort.sentence.s${step}`);
}

/** Kurzform hinter einem Satz. */
export function effortText(rpe: number | null | undefined): string {
  if (!rpe) return '';
  if (effortScale.value === 'words') return rpe >= 10 ? t('effort.max') : t('effort.left', { n: repsLeft(rpe) });
  return effortScale.value === 'rir' ? t('history.rir', { value: formatNumber(rpeToRir(rpe), 1) }) : `@${formatNumber(rpe, 1)}`;
}

/** Vorgabe im Plan: "RPE 8" oder "2 Wdh. in Reserve lassen". */
export function targetText(rpe: number): string {
  if (effortScale.value !== 'words') return t('plan.prescription.rpe', { rpe: formatNumber(rpe, 1) });
  return rpe >= 10 ? t('effort.max') : t('effort.target', { n: repsLeft(rpe) });
}
