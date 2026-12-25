<script setup lang="ts">
// «План»: die Woche und der gewählte Tag (plan/PlanWeek.vue). Alles Übrige steht darunter als kurze Zeile und öffnet sich
// als eigene Seite im selben Bereich - kein Fenster, weil die Seiten selbst Fenster öffnen (Routine, Ziel, Termin, Editor).
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t } from '@/i18n';
import { programName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { useGoalsStore } from '@/stores/goals';
import { usePlannedStore } from '@/stores/planned';
import { useRoutinesStore } from '@/stores/routines';
import { parseDay } from '@/lib/routines';
import CoachHint from '@/components/CoachHint.vue';
import GoalsPanel from '@/components/GoalsPanel.vue';
import PlannedPanel from '@/components/PlannedPanel.vue';
import RoutinesPanel from '@/components/RoutinesPanel.vue';
import WellnessCard from '@/components/WellnessCard.vue';
import PlanLibrary from '@/components/plan/PlanLibrary.vue';
import PlanLoad from '@/components/plan/PlanLoad.vue';
import PlanOwn from '@/components/plan/PlanOwn.vue';
import PlanProgram from '@/components/plan/PlanProgram.vue';
import PlanWeek from '@/components/plan/PlanWeek.vue';

const app = useAppStore();
const { activeProgram, checkIn, loadZone, loadingPrograms, otherPrograms, readinessToday, sessionActive } = storeToRefs(app);
const { views: goals } = storeToRefs(useGoalsStore());
const { next: extras } = storeToRefs(usePlannedStore());
const routines = useRoutinesStore();

const PAGES = { program: PlanProgram, routines: RoutinesPanel, planned: PlannedPanel, goals: GoalsPanel, wellness: WellnessCard, load: PlanLoad, library: PlanLibrary, own: PlanOwn } as const;
type Page = keyof typeof PAGES;

const rows = computed(() => {
  const out: { id: Page; label: string; value: string }[] = [];
  const p = activeProgram.value;
  if (p) out.push({ id: 'program', label: t('plan.week.program'), value: programName(p) });
  const running = routines.visible.filter((r) => routines.progressOf(r).state !== 'ended').length;
  out.push({ id: 'routines', label: t('routines.title'), value: running ? t('plan.week.active', { n: running }) : t('plan.week.none') });
  const extra = extras.value[0];
  out.push({ id: 'planned', label: t('planned.title'), value: extra ? parseDay(extra.date).toLocaleDateString(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short' }) : t('plan.week.none') });
  out.push({ id: 'goals', label: t('goals.title'), value: goals.value.length ? t('plan.week.active', { n: goals.value.length }) : t('plan.week.none') });
  out.push({ id: 'wellness', label: t('wellness.title'), value: readinessToday.value == null ? t('wellness.checkIn') : `${t('wellness.readiness')} ${readinessToday.value} %` });
  out.push({ id: 'load', label: t('plan.trainingLoad'), value: loadZone.value.label });
  out.push({ id: 'library', label: p ? t('plan.otherPrograms') : t('plan.startProgram'), value: '' });
  if (otherPrograms.value.length) out.push({ id: 'own', label: t('plan.myPrograms'), value: String(otherPrograms.value.length) });
  return out;
});

const page = ref<Page | null>(null);
const back = useTemplateRef<HTMLButtonElement>('back');
let scrollBefore = 0;
async function open(id: Page) {
  if (!page.value) scrollBefore = window.scrollY;
  page.value = id;
  await nextTick();
  window.scrollTo(0, 0);
  back.value?.focus({ preventScroll: true });
}
async function close() {
  const from = page.value;
  page.value = null;
  await nextTick();
  window.scrollTo(0, scrollBefore);
  document.querySelector<HTMLElement>(`[data-plan-row="${from}"]`)?.focus({ preventScroll: true });
}

// Check-in von «Главная» oder aus einer Erinnerung: direkt die Eingabe zeigen (auch wenn der Bereich gerade erst öffnet)
watch(() => checkIn.value.open, (isOpen) => { if (isOpen && page.value !== 'wellness') void open('wellness'); }, { immediate: true });
// Plan gestartet, gewechselt oder pausiert: zurück zur Woche, dort steht das Ergebnis
watch(() => activeProgram.value?.id, () => { if (page.value === 'program' || page.value === 'library' || page.value === 'own') { page.value = null; window.scrollTo(0, 0); } });
watch(() => otherPrograms.value.length, (n) => { if (!n && page.value === 'own') page.value = null; });
</script>

<template>
  <section>
      <div v-if="loadingPrograms" class="flex justify-center py-20">
          <div class="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent"></div>
      </div>

      <div v-else-if="page" class="plan-page" :class="{ 'pb-28': sessionActive }" :data-page="page" data-test="plan-page">
          <button ref="back" type="button" class="plan-back" data-back data-test="plan-back" @click="close">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 6l-6 6 6 6"/></svg>
              {{ t('plan.week.back') }}
          </button>
          <component :is="PAGES[page]" />
      </div>

      <PlanWeek v-else @library="open('library')">
          <template #hint><CoachHint id="plan" /></template>
          <ul class="plan-rows" data-test="plan-rows">
              <li v-for="r in rows" :key="r.id">
                  <button type="button" class="plan-row" :data-plan-row="r.id" @click="open(r.id)">
                      <span class="plan-row-label">{{ r.label }}</span>
                      <span class="plan-row-value">{{ r.value }}</span>
                      <svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>
                  </button>
              </li>
          </ul>
      </PlanWeek>
  </section>
</template>

<style scoped>
.plan-rows { margin-top: 2rem; border-top: 1px solid rgb(var(--c-fg) / 0.14); }
.plan-row { display: flex; min-height: 3.25rem; width: 100%; align-items: center; gap: 0.75rem; padding: 0.625rem 0; border-bottom: 1px solid rgb(var(--c-fg) / 0.14); text-align: left; color: rgb(var(--c-muted)); }
.plan-row:focus-visible, .plan-back:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; }
.plan-row-label { max-width: 60%; flex-shrink: 0; font-size: 16px; font-weight: 600; line-height: 1.3; color: rgb(var(--c-fg)); }
.plan-row-value { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 1.35; text-align: right; color: rgb(var(--c-fg-2)); }
.plan-back { display: inline-flex; min-height: 2.75rem; align-items: center; gap: 0.25rem; margin: -0.5rem 0 0.75rem -0.375rem; padding-right: 0.75rem; font-size: 16px; font-weight: 600; color: rgb(var(--c-fg-2)); }
/* Die Seite ist schon der Rahmen: keine Karte um den ganzen Inhalt */
.plan-page > .glass-panel { padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
</style>
