// Abstand zum Spiel in Worten: "MD-2" kennt nur, wer Trainingslehre gelernt hat.
import { t } from '@/i18n';
import type { MdLabel } from './matchDay';

const WHEN = { 'MD-1': 'before1', 'MD-2': 'before2', 'MD-3': 'before3', 'MD-4': 'before4', 'MD+1': 'after1', 'MD+2': 'after2' } as const satisfies Record<Exclude<MdLabel, 'MD'>, string>;

/** "Zwei Tage vor dem Spiel"; leer am Spieltag selbst und ohne Spiel in der Nähe. */
export const mdWhen = (label: MdLabel | null | undefined) => (label && label !== 'MD' ? t(`md.when.${WHEN[label]}`) : '');

/** "Zwei Tage vor dem Spiel: 15 % weniger Sätze"; leer, wenn die Phase keine Sätze streicht. */
export const mdLighter = (label: MdLabel | null | undefined, pct: number) => (pct > 0 && mdWhen(label) ? t('md.lighter', { when: mdWhen(label), pct }) : '');
