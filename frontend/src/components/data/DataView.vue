<script setup lang="ts">
// «Данные»: Kacheln (DataTiles.vue), dahinter je Thema eine ganze Seite im selben Bereich - wie bei «План».
// Welche Seite offen ist, steht im Store: Ringe, Rekorde, «gespeichert» usw. springen direkt dorthin.
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch, type Component } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAppStore, type DataPage } from '@/stores/app';
import { useAiStore } from '@/stores/ai';
import { useSwipeNav } from '@/lib/scrub';
import CoachHint from '@/components/CoachHint.vue';
import Spinner from '@/components/Spinner.vue';
import DataTiles from './DataTiles.vue';
import ObsidianModal from './ObsidianModal.vue';

// Seiten erst laden, wenn sie gebraucht werden (kleinerer Start); kurz nach dem Öffnen im Leerlauf vorladen,
// damit der Wechsel trotzdem ohne Wartezeit ist.
const loaders = {
  overview: () => import('./OverviewPanel.vue'),
  ai: () => import('./AiAnalysisPanel.vue'),
  history: () => import('./HistoryPanel.vue'),
  progress: () => import('./ProgressPanel.vue'),
  records: () => import('./RecordsPanel.vue'),
  calendar: () => import('./CalendarPanel.vue'),
  weight: () => import('@/components/athlete/DailyBodyCard.vue'),
  trends: () => import('@/components/athlete/BodyTrendsCard.vue'),
  sleep: () => import('@/components/athlete/SleepCard.vue'),
  tests: () => import('@/components/athlete/FitnessTestsCard.vue'),
  watch: () => import('@/components/athlete/WatchCard.vue'),
} as const;
const lazy = (name: keyof typeof loaders) => defineAsyncComponent(loaders[name] as () => Promise<Component>);

interface Page { parts: Component[]; /** Überschrift, wenn der Inhalt keine eigene hat. */ title?: boolean; /** Lebt von erfassten Einheiten. */ workouts?: boolean }
const PAGES: Record<DataPage, Page> = {
  overview: { parts: [lazy('overview')], title: true, workouts: true },
  history: { parts: [lazy('history')], title: true, workouts: true },
  progress: { parts: [lazy('progress')], title: true, workouts: true },
  records: { parts: [lazy('records')], title: true, workouts: true },
  // Plan-Tage, geplante Einheiten und Routinen gibt es auch ohne erfasste Einheiten
  calendar: { parts: [lazy('calendar')] },
  ai: { parts: [lazy('ai')] },
  body: { parts: [lazy('weight'), lazy('trends')] },
  sleep: { parts: [lazy('sleep')] },
  tests: { parts: [lazy('tests')] },
  watch: { parts: [lazy('watch')] },
};

const app = useAppStore();
const ai = useAiStore();
const { allWorkouts, dataPage, loadingHistory, tab } = storeToRefs(app);
let preload = 0;
onBeforeUnmount(() => window.clearTimeout(preload));
onMounted(() => {
  if (!ai.status) void ai.loadStatus();
  preload = window.setTimeout(() => { for (const load of Object.values(loaders)) void load().catch(() => undefined); }, 1200);
});

/** Die Analyse gibt es nur, wenn der Server einen API-Key hat. */
const page = computed(() => (dataPage.value === 'ai' && !ai.enabled ? null : dataPage.value));
const current = computed(() => (page.value ? PAGES[page.value] : null));

// Weg zurück: Rekorde -> Übung -> zurück zu den Rekorden, jeweils an die alte Stelle
const trail: { page: DataPage | null; y: number }[] = [];
const backButton = useTemplateRef<HTMLButtonElement>('backButton');
let returnTo: number | null = null;
watch(page, async (next, before) => {
  const y = returnTo ?? 0;
  if (next === null) trail.length = 0;
  else if (returnTo === null) trail.push({ page: before, y: window.scrollY });
  returnTo = null;
  await nextTick();
  window.scrollTo(0, y);
  if (next) backButton.value?.focus({ preventScroll: true });
  else document.querySelector<HTMLElement>(`[data-section="${before}"]`)?.focus({ preventScroll: true });
});
function back() {
  const last = trail.pop();
  returnTo = last?.y ?? 0;
  dataPage.value = last?.page ?? null;
}

// Nach rechts wischen = zurück
const content = useTemplateRef<HTMLElement>('content');
useSwipeNav(content, (dir) => { if (dir < 0) back(); });
</script>

<template>
  <section>
    <div v-if="page && current" :key="page" ref="content" class="data-page swipe-nav" :data-page="page" data-test="data-page">
      <button ref="backButton" type="button" class="data-back" data-back data-test="data-back" @click="back">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 6l-6 6 6 6"/></svg>
        {{ t('data.back') }}
      </button>
      <h2 v-if="current.title" class="display mb-4 text-3xl text-white">{{ t(`data.pages.${page as 'overview' | 'history' | 'progress' | 'records'}`) }}</h2>

      <Spinner v-if="loadingHistory && (current.workouts || page === 'calendar')" />
      <div v-else-if="current.workouts && !allWorkouts.length" class="glass-panel rounded-2xl px-6 py-12 text-center">
        <p class="font-mono text-sm caps tracking-widest text-slate-400">{{ t('data.empty') }}</p>
        <p class="mt-2 text-xs text-slate-500">{{ t('data.emptyInfo') }}</p>
        <button @click="tab = 'Training'" class="cyber-btn mt-6 rounded-xl px-5 py-3 text-xs font-bold">{{ t('data.startTraining') }}</button>
      </div>
      <template v-else>
        <!-- Die Balken der Kachel in groß: Wochen und Vergleich liegen im Überblick -->
        <button v-if="page === 'progress'" type="button" class="data-weeks" data-test="progress-weeks" @click="dataPage = 'overview'">
          {{ t('data.last12') }}
          <svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>
        </button>
        <component :is="part" v-for="(part, i) in current.parts" :key="i" />
      </template>
    </div>

    <DataTiles v-else @open="dataPage = $event"><CoachHint id="data" /></DataTiles>
    <ObsidianModal />
  </section>
</template>

<style scoped>
.data-back { display: inline-flex; min-height: 2.75rem; align-items: center; gap: 0.25rem; margin: -0.5rem 0 0.75rem -0.375rem; padding-right: 0.75rem; font-size: 16px; font-weight: 600; color: rgb(var(--c-fg-2)); }
.data-back:focus-visible, .data-weeks:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; }
.data-weeks { display: flex; min-height: 3.25rem; width: 100%; align-items: center; justify-content: space-between; margin-bottom: 1.25rem; border: solid rgb(var(--c-fg) / 0.14); border-width: 1px 0; text-align: left; font-size: 16px; font-weight: 600; color: rgb(var(--c-fg)); }
/* Die Seite ist schon der Rahmen: keine Karte um den ganzen Inhalt */
.data-page > section.glass-panel { padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
.data-page > section + section { margin-top: 2.5rem; }
</style>
