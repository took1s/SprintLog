<script setup lang="ts">
// Info-Seite einer Übung: Animation + Technik, eigene Werte, Kraft-Ziel. Aus Picker, Einheit und Katalog erreichbar.
import { computed, ref, watch } from 'vue';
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
/** Langsam mit Pause an beiden Endpunkten. Bei "Bewegung reduzieren" steht die Figur still, dann gibt es nichts zu verlangsamen. */
const slow = ref(false);
const canSlow = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
watch(() => ex.value?.id, (id) => { slow.value = false; if (id != null) guide.markSeen(id); }, { immediate: true });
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
          <div v-sheet-drag="closeExerciseInfo" class="glass-panel modal-panel flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl" role="dialog" aria-modal="true" :aria-label="exerciseName(ex)" data-test="exercise-info">
              <div class="flex items-start justify-between gap-3 px-6 pb-3 pt-6">
                  <div class="min-w-0">
                      <p class="text-tiny font-bold caps text-accent tracking-label">{{ muscleName(ex.muscleGroup) }} · {{ t(`tracking.${ex.trackingType}`) }}</p>
                      <h2 class="display mt-1 text-2xl leading-tight text-white">{{ exerciseName(ex) }}</h2>
                  </div>
                  <button type="button" @click="closeExerciseInfo" class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white" :aria-label="t('common.close')">✕</button>
              </div>

              <div class="flex-1 overflow-y-auto px-6 pb-6">
                  <!-- Eigene Übung: Eigenschaften nachträglich setzen (z. B. "Gravitron" = Hilfe, weniger ist besser) -->
                  <div v-if="ex.isCustom" class="mb-4 space-y-2" data-test="info-flags">
                      <label v-if="isWeight" class="flex min-h-[2.75rem] cursor-pointer items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-3 py-2">
                          <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="!!ex.isAssisted" @change="app.updateExerciseFlags(ex!, { isAssisted: ($event.target as HTMLInputElement).checked })" data-test="info-assisted" />
                          <span class="text-sm text-slate-200">{{ t('workout.assisted') }}</span>
                      </label>
                      <label class="flex min-h-[2.75rem] cursor-pointer items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-3 py-2">
                          <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="!!ex.perSide" @change="app.updateExerciseFlags(ex!, { perSide: ($event.target as HTMLInputElement).checked })" data-test="info-per-side" />
                          <span class="text-sm text-slate-200">{{ t('workout.perSide') }}</span>
                      </label>
                  </div>
                  <!-- Beschreibung (v. a. Übungen des KI-Coachs) -->
                  <div v-if="ex.description" class="mb-4 rounded-2xl border border-white/5 bg-black/30 p-4" data-test="info-description">
                      <p v-if="ex.byCoach" class="mb-2 text-tiny font-bold caps text-accent tracking-label">{{ t('info.byCoach') }}</p>
                      <p class="whitespace-pre-line text-sm leading-relaxed text-slate-200">{{ ex.description }}</p>
                  </div>
                  <!-- Technik -->
                  <div v-if="technique.motion || technique.technique" class="overflow-hidden rounded-2xl border border-white/5 bg-black/30">
                      <div v-if="technique.motion" class="fx-stage pb-3 text-center">
                          <ExerciseFigure :motion="technique.motion" :slow="slow" class="block h-48 w-full" />
                          <div class="mt-1 flex flex-wrap items-center justify-center gap-2 px-3">
                              <button v-if="canSlow" type="button" @click="slow = !slow" :aria-pressed="slow" data-test="info-slow"
                                      class="min-h-[2.75rem] rounded-xl border px-4 text-sm font-bold"
                                      :class="slow ? 'border-accent/40 bg-accent/15 text-accent' : 'border-white/10 bg-white/5 text-slate-200'">{{ t('info.slow') }}</button>
                              <ExerciseVideoLink :exercise="ex" />
                          </div>
                      </div>
                      <div v-if="technique.technique" class="p-4">
                          <div v-if="!meta.some((row) => row.key === 'primary')" class="mb-3 flex flex-wrap gap-1">
                              <span v-for="m in technique.technique.muscles" :key="m" class="rounded-md border border-accent/20 bg-accent/10 px-2 py-0.5 text-tiny font-bold caps text-accent tracking-label">{{ m }}</span>
                          </div>
                          <ol v-if="!howto" class="space-y-2">
                              <li v-for="(cue, i) in technique.technique.cues" :key="i" class="flex gap-3 text-sm leading-snug text-slate-200">
                                  <span class="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-tiny font-bold text-accent">{{ i + 1 }}</span>
                                  <span>{{ cue }}</span>
                              </li>
                          </ol>
                          <div v-else class="space-y-4" data-test="info-howto">
                              <section v-for="part in howtoSteps" :key="part.key" :data-howto="part.key">
                                  <h3 class="mb-2 text-sm font-bold text-white">{{ part.label }}</h3>
                                  <ol class="space-y-2">
                                      <li v-for="(step, i) in part.items" :key="i" class="flex gap-3 text-sm leading-snug text-slate-200">
                                          <span class="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-tiny font-bold text-accent">{{ i + 1 }}</span>
                                          <span>{{ step }}</span>
                                      </li>
                                  </ol>
                              </section>
                              <section data-howto="mistakes">
                                  <h3 class="mb-2 text-sm font-bold text-white">{{ t('info.mistakes') }}</h3>
                                  <ul class="space-y-2">
                                      <li v-for="(m, i) in howto.mistakes" :key="i" class="flex gap-3 text-sm leading-snug text-slate-200">
                                          <span class="w-5 flex-shrink-0 text-center font-bold text-red-400" aria-hidden="true">✕</span>
                                          <span>{{ m }}</span>
                                      </li>
                                  </ul>
                              </section>
                              <section data-howto="feel">
                                  <h3 class="mb-1 text-sm font-bold text-white">{{ t('info.feel') }}</h3>
                                  <p class="text-sm leading-snug text-slate-200">{{ howto.feel }}</p>
                              </section>
                              <section data-howto="start">
                                  <h3 class="mb-1 text-sm font-bold text-white">{{ t('info.firstWeight') }}</h3>
                                  <p class="text-sm leading-snug text-slate-200">{{ howto.start }}</p>
                              </section>
                          </div>
                      </div>
                  </div>
                  <p v-else-if="!ex.description" class="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-sm text-slate-500">{{ t('info.noTechnique') }}</p>
                  <div v-if="!technique.motion" class="mt-3 text-center"><ExerciseVideoLink :exercise="ex" /></div>

                  <!-- Gerät und Muskeln -->
                  <dl v-if="meta.length" class="mt-4 space-y-2 text-sm" data-test="info-meta">
                      <div v-for="row in meta" :key="row.key" class="flex gap-3" :data-meta="row.key">
                          <dt class="w-32 flex-shrink-0 text-slate-400">{{ row.label }}</dt>
                          <dd class="min-w-0 flex-1 font-semibold text-white">{{ row.value }}</dd>
                      </div>
                  </dl>

                  <!-- Feste Regeln (lib/pairings.ts), keine KI -->
                  <template v-if="pairings.length">
                      <h3 class="mb-1 mt-5 text-tiny font-bold caps text-slate-400 tracking-label">{{ t('pairing.title') }}</h3>
                      <ul data-test="info-pairings">
                          <li v-for="p in pairings" :key="p.exercise.id" class="flex items-center gap-1">
                              <button type="button" @click="openExerciseInfo(p.exercise.id, exerciseInfo!.source)" :data-pair="p.exercise.id" class="min-h-[2.75rem] min-w-0 flex-1 rounded-xl py-2 text-left hover:bg-white/5">
                                  <span class="line-clamp-2 break-words font-bold leading-snug text-white">{{ exerciseName(p.exercise) }}</span>
                                  <span class="block text-xs text-slate-400">{{ t(`pairing.${p.reason}`) }}</span>
                              </button>
                              <button type="button" @click="addPairing(p.exercise)" :data-pair-add="p.exercise.id" class="catalog-add flex-shrink-0" :aria-label="t('catalog.addToWorkout', { name: exerciseName(p.exercise) })">
                                  <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>
                              </button>
                          </li>
                      </ul>
                  </template>

                  <!-- Eigene Werte -->
                  <h3 class="mb-2 mt-5 text-tiny font-bold caps text-slate-400 tracking-label">{{ t('info.yourNumbers') }}</h3>
                  <div v-if="record" class="grid grid-cols-2 gap-2">
                      <div class="rounded-xl bg-white/5 p-3">
                          <div class="text-tiny font-bold caps text-slate-500 tracking-label">{{ t('info.last') }}</div>
                          <div class="mt-1 truncate font-mono text-sm font-bold text-white">{{ lastSetLabel(ex) || '-' }}</div>
                      </div>
                      <div class="rounded-xl bg-white/5 p-3">
                          <div class="text-tiny font-bold caps text-slate-500 tracking-label">{{ t('info.sessions') }}</div>
                          <div class="mt-1 font-mono text-sm font-bold text-white">{{ record.sessions }}</div>
                      </div>
                      <template v-if="isWeight">
                          <div class="rounded-xl bg-white/5 p-3">
                              <div class="text-tiny font-bold caps text-slate-500 tracking-label">{{ t('info.best') }}</div>
                              <div class="mt-1 font-mono text-sm font-bold text-white">{{ record.maxWeight ? formatNumber(record.maxWeight.value, 2) + ' ' + t('units.kg') : '-' }}</div>
                          </div>
                          <div class="rounded-xl bg-white/5 p-3">
                              <div class="text-tiny font-bold caps text-slate-500 tracking-label">{{ t('info.e1rm') }}</div>
                              <div class="mt-1 font-mono text-sm font-bold text-white">{{ record.maxE1RM ? formatNumber(record.maxE1RM.value, 1) + ' ' + t('units.kg') : '-' }}</div>
                          </div>
                      </template>
                  </div>
                  <p v-else class="text-sm text-slate-500">{{ t('info.never') }}</p>

                  <!-- Kraft-Ziel -->
                  <template v-if="isWeight">
                      <h3 class="mb-2 mt-5 text-tiny font-bold caps text-slate-400 tracking-label">{{ t('goals.title') }}</h3>
                      <button v-if="goalView" type="button" @click="goal" class="w-full rounded-2xl border border-accent/30 bg-accent/5 p-4 text-left transition-colors hover:bg-accent/10" data-test="info-goal">
                          <div class="flex items-baseline justify-between gap-2">
                              <span class="display text-lg text-white">{{ goalTargetLabel(goalView.goal) }}</span>
                              <span class="font-mono text-sm font-bold text-accent">{{ goalView.progress.percent }}%</span>
                          </div>
                          <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div class="h-full rounded-full bg-accent" :style="{ width: goalView.progress.percent + '%' }"></div></div>
                          <div class="mt-2 font-mono text-[11px] text-slate-300">{{ prescriptionLabel(goalView.next, goalView.goal) }}</div>
                          <div class="font-mono text-[11px] text-slate-500">{{ etaLabel(goalView.progress) }}</div>
                      </button>
                      <button v-else type="button" @click="goal" class="btn-secondary w-full rounded-2xl py-3.5 text-sm" data-test="info-set-goal">{{ t('goals.setGoal') }}</button>
                  </template>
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
