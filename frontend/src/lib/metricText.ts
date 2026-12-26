// Werte einer Kennzahl lesbar machen («82,5 кг», «1:15», «4,29 с») - für «Данные» und die Seite «Прогресс».
import { unitLabel } from '@/i18n/content';
import type { MetricOption } from './analytics';
import { formatClock, formatNumber } from './format';

/** Wert + Einheit getrennt (große Zahl, kleine Einheit). Lange Dauern als m:ss. */
export function metricParts(value: number | null | undefined, metric: MetricOption): { value: string; unit: string } {
  if (value == null) return { value: '--', unit: '' };
  if (metric.unit === 's' && value >= 60) return { value: formatClock(Math.round(value)), unit: '' };
  const digits = metric.unit === 'm' || metric.unit === 'reps' || metric.unit === 'W' ? 0 : metric.unit === 's' || metric.unit === 'kg' || metric.unit === 'km' ? 2 : 1;
  return { value: formatNumber(value, digits), unit: unitLabel(metric.unit) };
}

export function metricText(value: number | null | undefined, metric: MetricOption): string {
  const p = metricParts(value, metric);
  return p.unit ? `${p.value} ${p.unit}` : p.value;
}
