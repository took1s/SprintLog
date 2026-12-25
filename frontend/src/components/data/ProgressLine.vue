<script setup lang="ts">
// Verlauf einer Übung als eine Linie: x = Datum, dazu Hilfslinien mit Werten und der Rekord in Gold. Eigenes SVG statt
// chart.js: das ist beim Öffnen von «Данные» sofort da, ohne die große Bibliothek zu laden.
import { computed } from 'vue';
import { t } from '@/i18n';
import type { MetricOption, SeriesPoint } from '@/lib/analytics';
import { formatDate } from '@/lib/format';
import { metricParts, metricText } from '@/lib/metricText';
import { niceTicks } from '@/lib/progress';

const props = defineProps<{ points: SeriesPoint[]; metric: MetricOption; /** bester Wert aller Zeiten */ best: number | null; name: string }>();

const W = 358, RIGHT = 314, TOP = 12, BOTTOM = 140, PAD = 8;
const ticks = computed(() => niceTicks(props.points.map((p) => p.value)));
const y = (v: number) => {
  const low = ticks.value[0]!, high = ticks.value[ticks.value.length - 1]!;
  return Math.round((BOTTOM - ((v - low) / (high - low || 1)) * (BOTTOM - TOP)) * 10) / 10;
};
const dots = computed(() => {
  const times = props.points.map((p) => new Date(p.date).getTime());
  const first = times[0]!, span = times[times.length - 1]! - first;
  // Letzter Punkt mit dem Bestwert: dort steht der Rekord heute
  const record = props.points.map((p) => p.value).lastIndexOf(props.best ?? NaN);
  return props.points.map((p, i) => ({ x: Math.round((PAD + (span ? (times[i]! - first) / span : i / (times.length - 1)) * (RIGHT - PAD * 2)) * 10) / 10, y: y(p.value), record: i === record }));
});
const path = computed(() => dots.value.map((d) => `${d.x},${d.y}`).join(' '));
/** Viele Einheiten: nur noch die Linie, der letzte Wert und der Rekord. */
const shown = computed(() => dots.value.filter((d, i) => d.record || i === dots.value.length - 1 || dots.value.length <= 16).sort((a, b) => Number(a.record) - Number(b.record)));
const day = (p: SeriesPoint) => formatDate(p.date, { day: 'numeric', month: 'short' });
const label = computed(() => {
  const list = props.points, first = list[0]!, last = list[list.length - 1]!;
  return `${props.name}: ${day(first)} ${metricText(first.value, props.metric)}, ${day(last)} ${metricText(last.value, props.metric)}${props.best == null ? '' : `, ${t('progress.best')} ${metricText(props.best, props.metric)}`}`;
});
</script>

<template>
  <svg class="pl" :viewBox="`0 0 ${W} 166`" role="img" :aria-label="label" data-test="progress-line">
      <g v-for="v in ticks" :key="v"><path class="pl-grid" :d="`M0 ${y(v)}H${RIGHT}`" /><text :x="W" :y="y(v) + 4.5" text-anchor="end">{{ metricParts(v, metric).value }}</text></g>
      <polygon class="pl-area" :points="`${dots[0]!.x},${BOTTOM} ${path} ${dots[dots.length - 1]!.x},${BOTTOM}`" />
      <polyline class="pl-line" :points="path" />
      <circle v-for="d in shown" :key="d.x" :class="d.record ? 'pl-record' : 'pl-dot'" :cx="d.x" :cy="d.y" :r="d.record ? 6 : 3.5" />
      <text x="0" y="162">{{ day(points[0]!) }}</text>
      <text :x="RIGHT" y="162" text-anchor="end">{{ day(points[points.length - 1]!) }}</text>
  </svg>
</template>

<style scoped>
.pl { display: block; width: 100%; max-height: 16rem; overflow: visible; }
.pl text { font-size: 13px; fill: rgb(var(--c-fg-2)); font-family: var(--font-num); }
.pl-grid { stroke: rgb(var(--c-fg) / 0.12); }
.pl-area { fill: rgb(var(--c-today) / 0.16); }
.pl-line { fill: none; stroke: rgb(var(--c-today)); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.pl-dot { fill: rgb(var(--c-bg)); stroke: rgb(var(--c-today)); stroke-width: 2; }
.pl-record { fill: rgb(var(--c-warn)); stroke: rgb(var(--c-bg)); stroke-width: 2; }
</style>
