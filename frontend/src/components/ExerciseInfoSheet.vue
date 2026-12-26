<script setup lang="ts">
// Info-Seite einer Übung: oben die Figur, darunter drei Reiter (Ausführung, Muskeln, eigene Werte). Aus Picker, Einheit und Katalog erreichbar.
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { exerciseName, muscleName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { useUiStore } from '@/stores/ui';
import type { Exercise } from '@/types';
import { useGoalsStore } from '@/stores/goals';
import { useGuideStore } from '@/stores/guide';
import { techniqueFor } from '@/lib/figure';
import { metaFor } from '@/lib/exerciseMeta';
import { localizedTechnique } from '@/i18n/techniqueText';
import { howtoFor } from '@/i18n/howto';
import { formatNumber } from '@/lib/format';
import { etaLabel, goalTargetLabel, prescriptionLabel } from '@/lib/goalText';
import ExerciseFigure from '@/components/ExerciseFigure.vue';
import ExerciseVideoLink from '@/components/ExerciseVideoLink.vue';
import { vSheetDrag } from '@/lib/gestures';

const app = useAppStore();
const goals = useGoalsStore();
const ui = useUiStore();
const guide = useGuideStore();
const { exerciseInfo, picker, records, workoutBlocks } = storeToRefs(app);
const { closeExerciseInfo, exerciseFor, addExercises, lastSetLabel, openExerciseInfo, pairingsOf, togglePicked } = app;

const ex = computed(() => (exerciseInfo.value ? exerciseFor(exerciseInfo.value.id) : null));
const technique = computed(() => {
  const info = techniqueFor(ex.value);
  return { ...info, technique: localizedTechnique(info.key, info.technique) };
});
/** Ausführliche Anleitung (30 häufigste Übungen). Ersetzt die drei kurzen Hinweise. */
const howto = computed(() => howtoFor(ex.value));
const TABS = ['how', 'muscles', 'numbers'] as const;
const tab = ref<(typeof TABS)[number]>('how');
const scroller = useTemplateRef<HTMLElement>('scroller');
const bar = useTemplateRef<HTMLElement>('bar');
/** Reiter wechseln: war die Figur weggescrollt, beginnt der neue Inhalt direkt unter den Reitern. */
async function show(key: (typeof TABS)[number]) {
  tab.value = key;
  await nextTick();
  const top = (bar.value?.previousElementSibling as HTMLElement | null)?.offsetHeight ?? 0;
  if (scroller.value && scroller.value.scrollTop > top) scroller.value.scrollTop = top;
}
function step(by: number) {
  const key = TABS[(TABS.indexOf(tab.value) + by + TABS.length) % TABS.length]!;
  void show(key).then(() => bar.value?.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
}
/** Langsam mit Pause an beiden Endpunkten. Bei "Bewegung reduzieren" steht die Figur still, dann gibt es nichts zu verlangsamen. */
const slow = ref(false);
const canSlow = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
watch(() => ex.value?.id, (id) => { slow.value = false; tab.value = 'how'; if (scroller.value) scroller.value.scrollTop = 0; if (id != null) guide.markSeen(id); }, { immediate: true });
const howtoSteps = computed(() => (howto.value ? [
  { key: 'setup', label: t('info.setup'), items: howto.value.setup },
  { key: 'move', label: t('info.move'), items: howto.value.move },
] : []));
const record = computed(() => (ex.value ? records.value.get(`id:${ex.value.id}`) ?? null : null));
/** Gerät und Muskeln. Bei eigenen Übungen nur, was sicher erkennbar ist. */
const meta = computed(() => {
  if (!ex.value) return [];
  const { equipment, primary, secondary } = metaFor(ex.value);
  const names = (list: typeof primary) => list.map((m) => t(`anatomy.${m}`)).join(', ');
  return [
    { key: 'equipment', label: t('info.equipment'), value: equipment ? t(`equipment.${equipment}`) : '' },
    { key: 'primary', label: t('info.primary'), value: names(primary) },
    { key: 'secondary', label: t('info.secondary'), value: names(secondary) },
  ].filter((row) => row.value);
});
const isWeight = computed(() => (ex.value?.trackingType ?? 'WeightReps') === 'WeightReps');
const goalView = computed(() => (ex.value ? goals.viewFor(ex.value.id) : null));
const last = computed(() => (ex.value && record.value ? lastSetLabel(ex.value) : ''));
/** Nur, was es schon gibt - Striche sagen nichts. */
const numbers = computed(() => {
  const r = record.value;
  if (!ex.value) return [];
  const kg = (v: number, digits: number) => `${formatNumber(v, digits)} ${t('units.kg')}`;
  return [
    { key: 'sessions', label: t('info.sessions'), value: r ? String(r.sessions) : '' },
    { key: 'best', label: t('info.best'), value: isWeight.value && r?.maxWeight ? kg(r.maxWeight.value, 2) : '' },
    { key: 'e1rm', label: t('info.e1rm'), value: isWeight.value && r?.maxE1RM ? kg(r.maxE1RM.value, 1) : '' },
    { key: 'tracked', label: t('info.tracked'), value: t(`tracking.${ex.value.trackingType}`) },
  ].filter((row) => row.value);
});
const inWorkout = computed(() => !!ex.value && workoutBlocks.value.some((b) => b.exercise.id === ex.value!.id));
const selected = computed(() => !!ex.value && picker.value.selected.includes(ex.value.id));
/** Von selbst aufgegangen: Taste zurück zum Satz und eine, die das abschaltet. */
const byItself = computed(() => exerciseInfo.value?.source === 'guide');
function stopGuide() {
  guide.setOn(false);
  closeExerciseInfo();
  ui.toast(t('info.guideOff'), 'info');
}
const fromPicker = computed(() => exerciseInfo.value?.source === 'picker' && picker.value.open);

function pick() {
  if (!ex.value) return;
  togglePicked(ex.value.id);
  if (!selected.value) return;
  closeExerciseInfo();
}

/** "Passt gut zu ...". Beim Ersetzen und über fremden Fenstern (Tests, Coach) wäre ein zweites Hinzufügen verwirrend. */
const pairings = computed(() => (ex.value && exerciseInfo.value?.source !== 'overlay' && !byItself.value && picker.value.replaceFor == null ? pairingsOf(ex.value) : []));
/** Bei offener Auswahl nur vormerken, sonst direkt in die Einheit. */
function addPairing(e: Exercise) {
  if (picker.value.open) togglePicked(e.id);
  else {
    addExercises([e.id]);
    ui.toast(t('workout.toast.added', { name: exerciseName(e) }), 'success');
  }
}

function goal() {
  if (!ex.value) return;
  const id = ex.value.id;
  // Über einem anderen Sheet geöffnet: erst schließen, sonst läge das Ziel-Sheet darunter
  if (exerciseInfo.value?.source === 'overlay') closeExerciseInfo();
  goals.openGoal(id);
}
</script>

<template>
  <transition name="sheet">
      <div v-if="ex" class="fixed inset-0 flex items-end justify-center bg-ink/80 sm:items-center" @click.self="closeExerciseInfo" :class="exerciseInfo?.source === 'overlay' ? 'z-[85]' : 'z-[60]'">
          <div v-sheet-drag="closeExerciseInfo" class="glass-panel modal-panel info-sheet flex w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl" role="dialog" aria-modal="true" :aria-label="exerciseName(ex)" data-test="exercise-info">
              <div class="flex items-start justify-between gap-3 px-4 pb-3 pt-6">
                  <div class="min-w-0">
                      <p class="text-tiny font-bold caps text-accent tracking-label">{{ [muscleName(ex.muscleGroup), meta.find((row) => row.key === 'equipment')?.value].filter(Boolean).join(' · ') }}</p>
                      <h2 class="display mt-1 text-2xl leading-tight text-white">{{ exerciseName(ex) }}</h2>
                  </div>
                  <button type="button" @click="closeExerciseInfo" class="sheet-close" :aria-label="t('common.close')">✕</button>
              </div>

              <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                  <div>
                      <div v-if="technique.motion" class="relative">
                          <ExerciseFigure :motion="technique.motion" :slow="slow" class="block h-48 w-full" />
                          <div class="pointer-events-none absolute inset-x-0 top-0 flex justify-between [&>*]:pointer-events-auto">
                              <button v-if="canSlow" type="button" @click="slow = !slow" :aria-pressed="slow" :aria-label="t('info.slow')" data-test="info-slow"
                                      class="min-h-[2.75rem] min-w-[2.75rem] rounded-full px-4 text-sm font-semibold" :class="slow ? 'bg-accent/20 text-accent' : 'bg-white/10 text-white'">{{ formatNumber(0.5, 1) }}×</button>
                              <span v-else></span>
                              <ExerciseVideoLink :exercise="ex" />
                          </div>
                      </div>
                  </div>

                  <div ref="bar" class="info-tabs" role="tablist" :aria-label="exerciseName(ex)" @keydown.right.prevent="step(1)" @keydown.left.prevent="step(-1)">
                      <button v-for="key in TABS" :id="`info-tab-${key}`" :key="key" type="button" role="tab" :aria-selected="tab === key" :tabindex="tab === key ? 0 : -1" aria-controls="info-panel" :data-info-tab="key" @click="show(key)">{{ t(`info.tabs.${key}`) }}</button>
                  </div>

                  <div id="info-panel" role="tabpanel" :aria-labelledby="`info-tab-${tab}`">
                  <template v-if="tab === 'how'">
                      <!-- Beschreibung (v. a. Übungen des KI-Coachs) -->
                      <div v-if="ex.description" class="py-4" data-test="info-description">
                          <p v-if="ex.byCoach" class="mb-1 text-sm text-slate-400">{{ t('info.byCoach') }}</p>
                          <p class="whitespace-pre-line leading-relaxed text-white">{{ ex.description }}</p>
                      </div>
                      <div v-if="howto" data-test="info-howto">
                          <section v-for="part in howtoSteps" :key="part.key" :data-howto="part.key">
                              <h3 class="info-head">{{ part.label }}</h3>
                              <ol><li v-for="(item, i) in part.items" :key="i" class="info-step"><span class="info-mark">{{ i + 1 }}</span><span>{{ item }}</span></li></ol>
                          </section>
                          <section data-howto="mistakes">
                              <h3 class="info-head">{{ t('info.mistakes') }}</h3>
                              <ul><li v-for="(m, i) in howto.mistakes" :key="i" class="info-step"><span class="info-mark is-wrong" aria-hidden="true">✕</span><span>{{ m }}</span></li></ul>
                          </section>
                          <section data-howto="feel">
                              <h3 class="info-head">{{ t('info.feel') }}</h3>
                              <p class="info-text">{{ howto.feel }}</p>
                          </section>
                          <section data-howto="start">
                              <h3 class="info-head">{{ t('info.firstWeight') }}</h3>
                              <p class="info-text">{{ howto.start }}</p>
                          </section>
                      </div>
                      <ol v-else-if="technique.technique" data-test="info-cues">
                          <li v-for="(cue, i) in technique.technique.cues" :key="i" class="info-step"><span class="info-mark">{{ i + 1 }}</span><span>{{ cue }}</span></li>
                      </ol>
                      <p v-else-if="!ex.description && !technique.motion" class="py-5 text-slate-400">{{ t('info.noTechnique') }}</p>
                      <div v-if="!technique.motion" class="pt-3"><ExerciseVideoLink :exercise="ex" /></div>
                      <!-- Eigene Übung: Eigenschaften nachträglich setzen (z. B. "Gravitron" = Hilfe, weniger ist besser) -->
                      <div v-if="ex.isCustom" class="mt-3" data-test="info-flags">
                          <label v-if="isWeight" class="info-row cursor-pointer">
                              <span>{{ t('workout.assisted') }}</span>
                              <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="!!ex.isAssisted" @change="app.updateExerciseFlags(ex!, { isAssisted: ($event.target as HTMLInputElement).checked })" data-test="info-assisted" />
                          </label>
                          <label class="info-row cursor-pointer">
                              <span>{{ t('workout.perSide') }}</span>
                              <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="!!ex.perSide" @change="app.updateExerciseFlags(ex!, { perSide: ($event.target as HTMLInputElement).checked })" data-test="info-per-side" />
                          </label>
                      </div>
                  </template>

                  <template v-else-if="tab === 'muscles'">
                      <dl data-test="info-meta">
                          <div v-for="row in meta" :key="row.key" class="info-row" :data-meta="row.key"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div>
                          <div v-if="technique.technique && !meta.some((row) => row.key === 'primary')" class="info-row" data-meta="technique"><dt>{{ t('info.primary') }}</dt><dd>{{ technique.technique.muscles.join(', ') }}</dd></div>
                          <div v-if="!meta.length && !technique.technique" class="info-row" data-meta="group"><dt>{{ t('info.primary') }}</dt><dd>{{ muscleName(ex.muscleGroup) }}</dd></div>
                      </dl>
                      <!-- Feste Regeln (lib/pairings.ts), keine KI -->
                      <template v-if="pairings.length">
                          <h3 class="info-head">{{ t('pairing.title') }}</h3>
                          <ul data-test="info-pairings">
                              <li v-for="p in pairings" :key="p.exercise.id" class="info-row is-pair">
                                  <button type="button" @click="openExerciseInfo(p.exercise.id, exerciseInfo!.source)" :data-pair="p.exercise.id" class="min-h-[2.75rem] min-w-0 flex-1 py-2 text-left">
                                      <span class="line-clamp-2 break-words font-semibold leading-snug text-white">{{ exerciseName(p.exercise) }}</span>
                                      <span class="block text-sm text-slate-400">{{ t(`pairing.${p.reason}`) }}</span>
                                  </button>
                                  <button type="button" @click="addPairing(p.exercise)" :data-pair-add="p.exercise.id" class="catalog-add flex-shrink-0" :aria-label="t('catalog.addToWorkout', { name: exerciseName(p.exercise) })">
                                      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>
                                  </button>
                              </li>
                          </ul>
                      </template>
                  </template>

                  <template v-else>
                      <div v-if="last" class="pb-3 pt-5" data-test="info-last">
                          <p class="display break-words text-3xl leading-tight text-white">{{ last }}</p>
                          <p class="mt-1 text-sm text-slate-400">{{ t('info.last') }}</p>
                      </div>
                      <p v-if="!record" class="py-5 text-slate-400">{{ t('info.never') }}</p>
                      <dl data-test="info-numbers"><div v-for="row in numbers" :key="row.key" class="info-row" :data-number="row.key"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div></dl>
                      <!-- Kraft-Ziel -->
                      <template v-if="isWeight">
                          <button v-if="goalView" type="button" @click="goal" class="w-full py-4 text-left" data-test="info-goal">
                              <span class="flex items-baseline justify-between gap-3"><span class="text-slate-400">{{ t('goals.title') }}</span><span class="font-semibold text-white">{{ goalTargetLabel(goalView.goal) }} · {{ goalView.progress.percent }}%</span></span>
                              <span class="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/10"><span class="block h-full rounded-full bg-accent" :style="{ width: goalView.progress.percent + '%' }"></span></span>
                              <span class="mt-2 block text-sm text-white">{{ prescriptionLabel(goalView.next, goalView.goal) }}</span>
                              <span class="block text-sm text-slate-400">{{ etaLabel(goalView.progress) }}</span>
                          </button>
                          <button v-else type="button" @click="goal" class="info-row w-full" data-test="info-set-goal"><span>{{ t('goals.title') }}</span><b>{{ t('info.setGoal') }} ›</b></button>
                      </template>
                  </template>
                  </div>
              </div>

              <div v-if="byItself" class="border-t border-white/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <button type="button" @click="closeExerciseInfo" class="btn-primary w-full rounded-xl py-4 text-sm" data-test="guide-go">{{ t('info.guideGo') }}</button>
                  <button type="button" @click="stopGuide" class="mt-1 min-h-[2.75rem] w-full text-sm font-bold text-slate-400" data-test="guide-off">{{ t('info.guideStop') }}</button>
              </div>
              <div v-if="fromPicker" class="border-t border-white/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <button type="button" @click="pick" :disabled="inWorkout" class="w-full rounded-xl py-4 text-sm" :class="selected ? 'btn-secondary' : 'btn-primary'" data-test="info-pick">
                      {{ inWorkout ? t('picker.inWorkout') : selected ? t('info.selected') : t('info.select') }}
                  </button>
              </div>
          </div>
      </div>
  </transition>
</template>

<style scoped>
/* Feste Höhe: das Fenster springt beim Wechsel der Reiter nicht */
.info-sheet { height: min(92dvh, 46rem); }
.info-tabs { position: sticky; top: 0; z-index: 1; display: flex; margin: 0.75rem -1rem 0; padding: 0 1rem; background: var(--modal-bg); box-shadow: inset 0 -1px rgb(var(--c-fg) / 0.12); }
.info-tabs button { min-height: 3rem; min-width: 0; flex: 1 1 auto; padding: 0 0.25rem; border-bottom: 2px solid transparent; font-size: 0.9375rem; font-weight: 600; color: rgb(var(--c-fg-2)); }
.info-tabs button[aria-selected='true'] { border-color: rgb(var(--c-accent-text)); color: rgb(var(--c-fg)); }
.info-tabs button:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: -2px; }
.info-head { padding: 1.25rem 0 0.25rem; font-size: 0.9375rem; font-weight: 600; color: rgb(var(--c-fg-2)); }
.info-step, .info-text { font-size: 1.0625rem; line-height: 1.4; color: rgb(var(--c-fg)); }
.info-step { display: flex; gap: 1rem; padding: 0.875rem 0; }
.info-step + .info-step, .info-row + .info-row { border-top: 1px solid rgb(var(--c-fg) / 0.1); }
.info-mark { width: 1rem; flex-shrink: 0; font-weight: 700; color: rgb(var(--c-accent-text)); }
.info-mark.is-wrong { color: rgb(var(--c-danger-text)); }
.info-row { display: flex; min-height: 3.25rem; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.5rem 0; font-size: 0.9375rem; text-align: left; color: rgb(var(--c-fg-2)); }
.info-row dd, .info-row b { min-width: 0; text-align: right; font-size: 1.0625rem; font-weight: 600; color: rgb(var(--c-fg)); }
.info-row.is-pair { padding: 0.25rem 0; }
</style>
