<script setup lang="ts">
// «Данные»: Bild (Stoppuhr), der Verlauf einer Übung, darunter je Thema eine Zahl und eine Mini-Grafik aus den eigenen Einträgen, Antippen öffnet die ganze Seite.
// Ohne Einträge steht das da - keine Null, die wie ein Ergebnis aussieht. Was keine Zahl hat, folgt als kurze Zeile.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import { exerciseName } from '@/i18n/content';
import { recordHeadline, useAppStore, type DataPage } from '@/stores/app';
import { useAiStore } from '@/stores/ai';
import { useAthleteStore, weightTrend } from '@/stores/athlete';
import { useHealthStore } from '@/stores/health';
import { useOnboardingStore } from '@/stores/onboarding';
import { exerciseSeries } from '@/lib/analytics';
import { latestRecord, latestTest, monthRunning, weekTotal } from '@/lib/dataTiles';
import { TESTS, formatValue } from '@/lib/fitnessTests';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { metricParts } from '@/lib/metricText';
import { exerciseTrends, metricsOf, recentSeries, sortTrends, sparkPoints, summarize, type ExerciseTrend } from '@/lib/progress';
import { parseDay } from '@/lib/routines';
import { formatHours } from '@/lib/sleep';
import { appearance, isSky } from '@/lib/theme';
import PagePicture from '@/components/decor/PagePicture.vue';
import ProgressLine from './ProgressLine.vue';

const emit = defineEmits<{ open: [DataPage] }>();

const app = useAppStore();
const ai = useAiStore();
const athlete = useAthleteStore();
const health = useHealthStore();
const { allWorkouts, clockDate, historyKnown, loadingHistory, nights, progress, recordList, records: allRecords, weekly } = storeToRefs(app);
const { daily, tests, today } = storeToRefs(athlete);
const { football } = storeToRefs(useOnboardingStore());

/** `value` leer = noch nichts da, dann erklärt nur `note`. */
interface Tile { id: DataPage; label: string; value: string; unit?: string; note: string; line?: string }

const W = 160, H = 34;
/** Eine Linie braucht zwei Punkte; ein einzelner Wert ist kein Verlauf. */
const line = (values: readonly number[], minSpan = 0) => (values.length > 1 ? sparkPoints(values, W, H, 2, minSpan) : '');
const relative = (day: Date | string) => formatRelative(day, clockDate.value);

/** Keine Einheiten auf dem Gerät: lädt noch, nicht geladen (offline am neuen Gerät) oder wirklich nichts erfasst. */
const noWorkouts = computed(() => (loadingHistory.value ? t('common.loading') : historyKnown.value ? t('data.tiles.none') : t('data.tiles.unknown')));

// ---------- Verlauf einer Übung ----------
const nameOf = (x: ExerciseTrend) => exerciseName(x.record.exerciseId, x.record.name);
const CHIPS = 6;
/** Die häufigsten Übungen, von denen es einen Verlauf gibt; ohne eine einzige: die mit einem Wert. */
const lifts = computed(() => {
  const all = sortTrends(exerciseTrends(allRecords.value.values(), allWorkouts.value, clockDate.value), 'sessions', nameOf).filter((x) => x.latest != null);
  const lines = all.filter((x) => x.recent.length > 1);
  return lines.length ? lines : all.slice(0, 1);
});
/** Dieselbe Auswahl wie auf der Seite «Прогресс»: Antippen des Verlaufs öffnet genau diese Übung. */
const lift = computed(() => lifts.value.find((x) => x.key === progress.value.key) ?? lifts.value[0] ?? null);
const chips = computed(() => {
  const top = lifts.value.slice(0, CHIPS);
  return lift.value && !top.includes(lift.value) ? [lift.value, ...top.slice(0, CHIPS - 1)] : top;
});
const chart = computed(() => {
  const x = lift.value;
  if (!x) return null;
  const all = exerciseSeries(allWorkouts.value, x.key, x.metric.key);
  const { points, all: whole } = recentSeries(all, clockDate.value);
  const change = summarize(points, !!x.metric.lowerIsBetter)?.change ?? null;
  return {
    points, best: summarize(all, !!x.metric.lowerIsBetter)?.best.value ?? null, ...metricParts(x.latest, x.metric),
    better: (change ?? 0) > 0,
    change: change == null ? '' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}\u00a0% ${t(whole ? 'data.tiles.sinceStart' : 'data.tiles.quarter')}`,
  };
});
function openLift() {
  if (lift.value) progress.value.key = lift.value.key;
  emit('open', 'progress');
}

/** Umfang der Woche für die Zeile «Обзор». */
const weekLine = computed(() => {
  if (!allWorkouts.value.length) return '';
  const w = weekTotal(weekly.value);
  const amount = w.metric === 'sessions' ? tn('units.workouts', w.current) : `${formatNumber(w.current, 0)}\u00a0${t('units.kg')}`;
  return `${amount} ${t('data.tiles.week')}`;
});
/** "9 тренировок" -> große Zahl und Wort (Beugung kommt aus den Pluralformen). */
function count(n: number) {
  return { value: String(n), unit: tn('units.workouts', n).replace(String(n), '').trim() };
}

const records = computed<Tile>(() => {
  const tile = { id: 'records' as const, label: t('data.pages.records') };
  const r = latestRecord(recordList.value.filter((x) => recordHeadline(x) !== '--'));
  if (!r) return { ...tile, value: '', note: allWorkouts.value.length ? t('data.tiles.none') : noWorkouts.value };
  const series = exerciseSeries(allWorkouts.value, r.key, metricsOf(r)[0]!.key).slice(-12).map((p) => p.value);
  // "82,5 kg": die Einheit klein; Zusammengesetztes ("−20 kg × 8") bleibt ganz
  const [, value, unit] = /^([\d\s.,:]+) (\D+)$/.exec(recordHeadline(r)) ?? [null, recordHeadline(r), ''];
  return { ...tile, value: value!, unit, note: exerciseName(r.exerciseId, r.name), line: line(series) };
});

const history = computed<Tile>(() => {
  const tile = { id: 'history' as const, label: t('data.pages.history') };
  const last = allWorkouts.value[0];
  if (!last) return { ...tile, value: '', note: noWorkouts.value };
  const minutes = (s?: number | null) => Math.round((s ?? 0) / 60);
  const min = minutes(last.durationSeconds);
  const series = allWorkouts.value.slice(0, 12).map((w) => minutes(w.durationSeconds)).filter((n) => n > 0).reverse();
  // Ohne Dauer (nachgetragen) keine erfundenen 0 Minuten: dann nur, wann es war
  return { ...tile, value: min ? String(min) : relative(last.date), unit: min ? t('units.min') : '', note: min ? relative(last.date) : '', line: line(series, 20) };
});

const body = computed<Tile>(() => {
  const tile = { id: 'body' as const, label: t('data.pages.body') };
  const last = [...daily.value].reverse().find((d) => d.weightKg != null);
  const protein = athlete.proteinOn(today.value);
  if (!last) return protein ? { ...tile, value: String(protein), unit: t('units.g'), note: `${t('body.protein')}, ${relative(parseDay(today.value))}` } : { ...tile, value: '', note: t('data.tiles.none') };
  const eaten = protein ? t('data.tiles.protein', { g: protein }) : '';
  const when = last.day === today.value && eaten ? '' : relative(parseDay(last.day));
  const trend = weightTrend(daily.value, today.value).map((p) => p.avg).filter((v): v is number => v != null);
  return { ...tile, value: formatNumber(last.weightKg), unit: t('units.kg'), note: [when, eaten].filter(Boolean).join(' · '), line: line(trend, 2) };
});

const sleep = computed<Tile>(() => {
  const tile = { id: 'sleep' as const, label: t('data.pages.sleep') };
  const list = nights.value.filter((n) => n.day <= today.value);
  const last = list[list.length - 1];
  if (!last) return { ...tile, value: '', note: t('data.tiles.none') };
  return { ...tile, value: formatHours(last.hours), unit: t('units.h'), note: relative(parseDay(last.day)), line: line(list.slice(-14).map((n) => n.hours), 2) };
});

const month = computed<Tile>(() => {
  const tile = { id: 'calendar' as const, label: t('data.pages.calendar') };
  if (!allWorkouts.value.length) return { ...tile, value: '', note: noWorkouts.value };
  const days = monthRunning(allWorkouts.value, clockDate.value);
  const n = days[days.length - 1]!;
  return { ...tile, ...count(n), note: clockDate.value.toLocaleDateString(intlLocale(), { month: 'long' }), line: n ? line(days) : '' };
});

/** Sprint- und Sprungtests sind auf Fußball geeicht. Eingetragene Ergebnisse bleiben immer erreichbar. */
const test = computed<Tile | null>(() => {
  const tile = { id: 'tests' as const, label: t('data.pages.tests') };
  const last = latestTest(tests.value);
  if (last) return { ...tile, value: formatValue(last.id, last.value, intlLocale()), unit: t(`tests.units.${TESTS[last.id].unit}`), note: t(`tests.names.${last.id}`), line: line(last.values.slice(-8)) };
  return football.value ? { ...tile, value: '', note: t('data.tiles.none') } : null;
});

const tiles = computed(() => [records.value, history.value, body.value, sleep.value, month.value, test.value].filter((x): x is Tile => !!x));

const rows = computed(() => {
  const out: { id: DataPage; label: string; value: string }[] = [
    { id: 'overview', label: t('data.pages.overview'), value: weekLine.value },
  ];
  // Nur, wenn der Server einen API-Key hat
  if (ai.enabled) out.push({ id: 'ai', label: t('data.pages.ai'), value: ai.analysis ? formatDate(ai.analysis.generatedAt, { day: 'numeric', month: 'short' }) : '' });
  out.push({ id: 'watch', label: t('watch.title'), value: t(`watch.status.${!health.available ? 'web' : health.connected ? 'on' : 'off'}`) });
  return out;
});
</script>

<template>
  <div class="frame" data-test="data-tiles">
    <div class="frame-top pic-top data-top">
      <PagePicture v-if="isSky(appearance.theme)" name="data" />
      <button type="button" class="pic-text dt-tile" data-section="progress" @click="openLift">
          <span class="dt-label">{{ t('data.pages.progress') }}<template v-if="lift"> · {{ nameOf(lift) }}</template></span>
          <span v-if="chart" class="dt-figure is-big"><b class="dt-value">{{ chart.value }}</b> <span v-if="chart.unit" class="dt-unit">{{ chart.unit }}</span> <span v-if="chart.change" class="dt-change" :class="{ 'is-up': chart.better }" data-test="data-change">{{ chart.change }}</span></span>
          <span v-else class="dt-note">{{ noWorkouts }}</span>
      </button>
      <div v-if="chips.length > 1" class="no-scrollbar dt-chips" data-own-swipe role="group" :aria-label="t('progress.changeExercise')" data-test="data-chips">
          <button v-for="x in chips" :key="x.key" type="button" class="dt-chip" :aria-pressed="x.key === lift?.key" :data-lift="x.key" @click="progress.key = x.key">{{ nameOf(x) }}</button>
      </div>
      <button v-if="lift && chart && chart.points.length > 1" type="button" class="dt-chart" :aria-label="`${t('data.pages.progress')}: ${nameOf(lift)}`" data-test="data-chart" @click="openLift">
          <ProgressLine :points="chart.points" :metric="lift.metric" :best="chart.best" :name="nameOf(lift)" />
      </button>
    </div>
    <div class="frame-sheet">
      <slot />
      <div class="dt-grid" :class="{ 'is-odd': tiles.length % 2 }">
          <button v-for="x in tiles" :key="x.id" type="button" class="dt-tile" :data-section="x.id" @click="emit('open', x.id)">
              <span class="dt-label">{{ x.label }}</span>
              <span v-if="x.value" class="dt-figure"><b class="dt-value">{{ x.value }}</b> <span v-if="x.unit" class="dt-unit">{{ x.unit }}</span></span>
              <span v-if="x.note" class="dt-note">{{ x.note }}</span>
              <svg v-if="x.line" class="dt-line" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true"><polyline :points="x.line" /></svg>
          </button>
      </div>

      <ul class="dt-rows">
          <li v-for="r in rows" :key="r.id">
              <button type="button" class="dt-row" :data-section="r.id" @click="emit('open', r.id)">
                  <span class="dt-row-label">{{ r.label }}</span>
                  <span class="dt-row-value">{{ r.value }}</span>
                  <svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>
              </button>
          </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.dt-tile { display: flex; min-width: 0; width: 100%; min-height: 4.5rem; flex-direction: column; align-items: stretch; text-align: left; border-radius: var(--r-md); -webkit-tap-highlight-color: transparent; }
.dt-tile:focus-visible, .dt-row:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 4px; }
.dt-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2rem 1.5rem; }
.is-odd > :last-child { grid-column: 1 / -1; }
.dt-label { font-size: 15px; line-height: 1.35; color: rgb(var(--c-fg-2)); }
.dt-figure { margin-top: 1px; color: rgb(var(--c-fg-2)); }
.dt-value { font-family: var(--font-num); font-size: 1.875rem; font-weight: 700; line-height: 1.15; letter-spacing: -0.01em; color: rgb(var(--c-fg)); }
.dt-unit { font-size: 15px; }
.dt-note { font-size: 14px; line-height: 1.35; color: rgb(var(--c-fg-2)); overflow-wrap: break-word; hyphens: auto; }
.data-top > .dt-tile { min-height: 0; }
.is-big .dt-value { font-size: 2.75rem; line-height: 1.1; }
.is-big .dt-unit { font-size: 17px; }
.dt-change { margin-left: 0.5rem; font-size: 15px; font-weight: 700; white-space: nowrap; }
.dt-change.is-up { color: rgb(var(--c-success-text)); }
.dt-chips { display: flex; gap: 8px; margin: 1rem -1rem 0; overflow-x: auto; padding: 2px 1rem; }
.dt-chip { min-height: 2.75rem; max-width: 14rem; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-radius: var(--r-pill); padding: 0 1rem; font-size: 15px; font-weight: 600; color: rgb(var(--c-fg)); background: rgb(var(--c-fg) / 0.09); }
.dt-chip[aria-pressed='true'] { color: rgb(var(--c-bg)); background: rgb(var(--c-fg)); }
.dt-chart { display: block; width: 100%; margin-top: 1rem; border-radius: var(--r-md); }
.dt-chip:focus-visible, .dt-chart:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; }
/* Unten bündig: in einer Reihe stehen die Linien auf einer Höhe, auch wenn ein Name zwei Zeilen braucht */
.dt-line { display: block; height: 2.125rem; width: 100%; margin-top: auto; overflow: visible; }
.dt-grid .dt-note { margin-bottom: 0.5rem; }
.dt-line polyline { fill: none; stroke: rgb(var(--c-fg)); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }

.dt-rows { margin-top: 2rem; border-top: 1px solid rgb(var(--c-fg) / 0.14); }
.dt-row { display: flex; min-height: 3.25rem; width: 100%; align-items: center; gap: 0.75rem; padding: 0.625rem 0; border-bottom: 1px solid rgb(var(--c-fg) / 0.14); text-align: left; color: rgb(var(--c-muted)); }
.dt-row-label { max-width: 65%; flex-shrink: 0; font-size: 16px; font-weight: 600; line-height: 1.3; color: rgb(var(--c-fg)); }
.dt-row-value { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 1.35; text-align: right; color: rgb(var(--c-fg-2)); }
</style>
