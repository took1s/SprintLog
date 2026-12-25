<script setup lang="ts">
// Schlaf: Mittel der letzten 7 und 30 Tage und der ganzen Zeit; Antippen zeigt den Verlauf dazu.
// Quellen: Uhr (Apple Health) und Stunden aus dem Check-in (lib/sleep.ts).
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import { useAppStore } from '@/stores/app';
import { useAthleteStore } from '@/stores/athlete';
import { parseDay } from '@/lib/routines';
import { formatHours, SLEEP_RANGES, sleepAverage, sleepSeries, type SleepRange } from '@/lib/sleep';

const { today } = storeToRefs(useAthleteStore());
const { nights } = storeToRefs(useAppStore());
const range = ref<SleepRange>('week');

const averages = computed(() => SLEEP_RANGES.map((r) => ({ range: r, ...sleepAverage(nights.value, today.value, r) })));
const current = computed(() => averages.value.find((a) => a.range === range.value)!);
const series = computed(() => sleepSeries(nights.value, today.value, range.value));

const W = 300, H = 120, PAD_L = 24, PAD_B = 16, TOP = 6;
const label = (from: string) => {
  const d = parseDay(from);
  if (range.value === 'week') return d.toLocaleDateString(intlLocale(), { weekday: 'short' });
  return d.toLocaleDateString(intlLocale(), series.value.unit === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });
};
const chart = computed(() => {
  const bars = series.value.bars;
  const max = Math.max(9, Math.ceil(Math.max(...bars.map((b) => b.hours ?? 0))));
  const step = (W - PAD_L) / Math.max(1, bars.length);
  const y = (h: number) => TOP + (1 - h / max) * (H - PAD_B - TOP);
  const width = Math.min(28, step * 0.72);
  // Beschriftung: Woche jeder Tag, sonst Anfang, Mitte, Ende
  const n = bars.length;
  const labelled = range.value === 'week' ? bars.map((_, i) => i) : [...new Set(n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : bars.map((_, i) => i))];
  return {
    bars: bars.map((b, i) => ({ ...b, x: PAD_L + i * step + (step - width) / 2, y: y(b.hours ?? 0), h: H - PAD_B - y(b.hours ?? 0), text: b.hours == null ? '' : `${label(b.from)}: ${formatHours(b.hours)}` })),
    width,
    ticks: [0, 3, 6, 9].map((v) => ({ v, y: y(v) })),
    avgY: current.value.avg == null ? null : y(current.value.avg),
    labels: labelled.map((i) => ({
      key: i, text: label(bars[i]!.from),
      x: range.value !== 'week' && i === 0 && n > 2 ? PAD_L : range.value !== 'week' && i === n - 1 && n > 2 ? W : PAD_L + (i + 0.5) * step,
      anchor: range.value !== 'week' && n > 2 ? (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') : 'middle',
    })),
  };
});
const summary = computed(() => `${t('sleep.chart')}: ${chart.value.bars.filter((b) => b.text).map((b) => b.text).join(', ')}`);
</script>

<template>
  <section class="glass-panel rounded-3xl p-5" data-test="sleep-card">
      <h2 class="display text-2xl text-white">{{ t('sleep.title') }}</h2>
      <p v-if="!nights.length" class="mt-3 rounded-xl bg-white/[0.04] p-3 text-[11px] leading-snug text-slate-400" data-test="sleep-empty">{{ t('sleep.empty') }}</p>
      <template v-else>
          <div class="mt-3 grid grid-cols-3 gap-2" role="radiogroup" :aria-label="t('sleep.range')">
              <button v-for="a in averages" :key="a.range" type="button" role="radio" :aria-checked="range === a.range" :data-sleep-range="a.range" @click="range = a.range"
                      class="min-h-[4.5rem] rounded-2xl border px-2 py-2 text-center transition-colors" :class="range === a.range ? 'border-accent/70 bg-accent/15' : 'border-white/10 bg-white/5'">
                  <span class="block text-tiny font-bold text-slate-400">{{ t(`sleep.ranges.${a.range}`) }}</span>
                  <span class="block font-mono text-xl font-black text-white" data-test="sleep-avg">{{ a.avg == null ? '–' : formatHours(a.avg) }}</span>
                  <span class="block text-tiny text-slate-400">{{ tn('units.nights', a.nights) }}</span>
              </button>
          </div>
          <template v-if="current.nights">
              <svg :viewBox="`0 0 ${W} ${H}`" class="mt-4 h-auto w-full" role="img" :aria-label="summary" data-test="sleep-chart">
                  <g v-for="tk in chart.ticks" :key="tk.v">
                      <line :x1="PAD_L" :x2="W" :y1="tk.y" :y2="tk.y" class="chart-grid" />
                      <text :x="PAD_L - 6" :y="tk.y + 3" text-anchor="end" class="chart-axis">{{ tk.v }}</text>
                  </g>
                  <template v-for="b in chart.bars" :key="b.from">
                      <rect v-if="b.hours != null" :x="b.x" :y="b.y" :width="chart.width" :height="b.h" rx="2" class="sleep-bar"><title>{{ b.text }}</title></rect>
                  </template>
                  <line v-if="chart.avgY != null" :x1="PAD_L" :x2="W" :y1="chart.avgY" :y2="chart.avgY" class="sleep-avg-line" />
                  <text v-for="l in chart.labels" :key="l.key" :x="l.x" :y="H - 2" :text-anchor="l.anchor" class="chart-axis">{{ l.text }}</text>
              </svg>
              <p class="mt-2 text-tiny leading-snug text-slate-400">{{ t(`sleep.caption.${series.unit}`) }}</p>
          </template>
          <p v-else class="mt-3 text-tiny text-slate-400">{{ t('sleep.none') }}</p>
      </template>
  </section>
</template>
