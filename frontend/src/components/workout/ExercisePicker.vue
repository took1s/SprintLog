<script setup lang="ts">
// Übungen zur Einheit hinzufügen: suchen (alle Sprachen + Slang), zuletzt genutzt, Favoriten, mehrere auf einmal.
import { computed, nextTick, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { exerciseName, muscleName } from '@/i18n/content';
import { useAppStore, type PickerFilter } from '@/stores/app';
import { vSheetDrag } from '@/lib/gestures';
import { ZONES } from '@/lib/exerciseZones';
import PickerRow from '@/components/workout/PickerRow.vue';

const app = useAppStore();
const { homeOnly, picker, pickerFamily, pickerGroups, pickerMuscles, pickerZones, pickerResults, replaceSuggestions } = storeToRefs(app);
const { confirmPicker, exerciseFor, openCustomModal, openExerciseInfo, togglePicked, togglePickerZone } = app;

/** Ersetzen-Modus: welche Übung wird getauscht? */
const replacing = computed(() => (picker.value.replaceFor != null ? exerciseFor(picker.value.replaceFor) : null));

/** Unter "Alle" führt der Weg über Zone und Familie, Suche und "Zuletzt" zeigen direkt Übungen. */
const browsing = computed(() => picker.value.filter === 'all' && !picker.value.query.trim());
const FILTERS: PickerFilter[] = ['recent', 'favorites', 'all'];
const searchInput = ref<HTMLInputElement | null>(null);

watch(() => picker.value.open, async (open) => {
  if (!open) return;
  await nextTick();
  // Auf Touch-Geräten nicht sofort die Tastatur öffnen - zuerst sieht man "Zuletzt".
  if (window.matchMedia?.('(pointer: fine)').matches) searchInput.value?.focus();
});

function createCustom() {
  const name = picker.value.query.trim();
  picker.value.open = false;
  openCustomModal(name);
}
</script>

<template>
  <transition name="sheet">
      <div v-if="picker.open" class="backdrop fixed inset-0 z-40 flex items-end justify-center sm:items-center" @click.self="picker.open = false">
          <div v-sheet-drag="() => (picker.open = false)" class="modal-panel glass-panel flex h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:h-[80vh] sm:rounded-3xl" role="dialog" aria-modal="true" :aria-label="t('picker.title')">
              <div class="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
                  <div v-if="replacing" class="min-w-0">
                      <p class="text-tiny font-bold caps text-accent tracking-label">{{ t('picker.replaceKicker') }}</p>
                      <h2 class="display truncate text-2xl text-white">{{ exerciseName(replacing) }}</h2>
                  </div>
                  <h2 v-else class="display text-2xl text-white">{{ t('picker.title') }}</h2>
                  <button type="button" @click="picker.open = false" class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-white" :aria-label="t('common.close')">✕</button>
              </div>

              <div class="px-5">
                  <label class="field flex items-center gap-2 rounded-xl px-3">
                      <svg class="h-5 w-5 flex-shrink-0 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
                      <input ref="searchInput" v-model="picker.query" type="search" :placeholder="t('picker.search')" :aria-label="t('picker.search')"
                             class="h-12 w-full bg-transparent text-white outline-none placeholder:text-slate-500" data-test="picker-search">
                      <button v-if="picker.query" type="button" @click="picker.query = ''" class="-mr-2 flex h-11 w-11 flex-shrink-0 items-center justify-center text-slate-400 hover:text-white" :aria-label="t('common.clear')">✕</button>
                  </label>

                  <template v-if="!picker.query.trim()">
                      <div class="mt-3 flex gap-1 rounded-xl bg-white/5 p-1" role="tablist">
                          <button v-for="f in FILTERS" :key="f" type="button" role="tab" :aria-selected="picker.filter === f" @click="picker.filter = f"
                                  class="flex-1 rounded-lg py-2 text-xs font-bold transition-colors" :class="picker.filter === f ? 'bg-surface text-white shadow-sm' : 'text-slate-400'">{{ t(`picker.filters.${f}`) }}</button>
                      </div>
                  </template>
                  <!-- "Zu Hause" bleibt auch beim Suchen sichtbar: ein versteckter Filter sähe aus wie fehlende Übungen -->
                  <div class="no-scrollbar -mx-5 mt-3 flex items-center gap-2 overflow-x-auto px-5 pb-1">
                      <h3 v-if="browsing && !replacing" class="mr-auto whitespace-nowrap font-bold text-white">{{ t('picker.zoneQuestion') }}</h3>
                      <button type="button" @click="homeOnly = !homeOnly" class="chip flex-shrink-0" :class="homeOnly ? 'chip-active' : 'chip-idle'" :aria-pressed="homeOnly" data-test="picker-home">{{ t('homeFilter.label') }}</button>
                      <template v-if="!picker.query.trim() && !browsing">
                          <button type="button" @click="picker.category = 'Gym'; picker.muscle = null" class="chip flex-shrink-0" :class="picker.category === 'Gym' ? 'chip-active' : 'chip-idle'">{{ t('categories.Gym') }}</button>
                          <button type="button" @click="picker.category = 'Football'; picker.muscle = null" class="chip flex-shrink-0" :class="picker.category === 'Football' ? 'chip-active' : 'chip-idle'">{{ t('categories.Football') }}</button>
                          <span class="mx-1 w-px flex-shrink-0 bg-white/10" aria-hidden="true"></span>
                          <button v-for="m in pickerMuscles" :key="m" type="button" @click="picker.muscle = picker.muscle === m ? null : m"
                                  class="chip flex-shrink-0" :class="picker.muscle === m ? 'chip-active' : 'chip-idle'">{{ muscleName(m) }}</button>
                      </template>
                  </div>
              </div>

              <ul class="mt-2 flex-1 overflow-y-auto px-3 pb-4" role="listbox" :aria-multiselectable="!replacing" :aria-label="t('picker.title')">
                  <!-- Ersetzen: passende Alternativen zuerst -->
                  <template v-if="replacing && replaceSuggestions.length && !picker.query.trim()">
                      <li class="px-2 pb-1 pt-2 text-tiny font-bold caps text-slate-400 tracking-label" role="presentation">{{ t('picker.suggestions') }}</li>
                      <li v-for="alt in replaceSuggestions" :key="'s' + alt.exercise.id" class="flex items-center gap-1">
                          <button type="button" role="option" :aria-selected="false" @click="togglePicked(alt.exercise.id)" :data-replace="alt.exercise.id"
                                  class="flex min-w-0 flex-1 items-center gap-3 rounded-xl bg-accent/5 px-3 py-3 text-left ring-1 ring-inset ring-accent/20 transition-colors hover:bg-accent/10">
                              <span class="min-w-0 flex-1">
                                  <!-- Zwei Zeilen statt Abschneiden: "Bankdrücken Schrägbank ..." unterscheidet sich oft erst am Ende -->
                                  <span class="line-clamp-2 break-words font-bold leading-snug text-white">{{ exerciseName(alt.exercise) }}</span>
                                  <span class="mt-0.5 block truncate font-mono text-[11px] text-accent">{{ alt.reasons.map((r) => t(`picker.reason.${r}`)).join(' · ') || muscleName(alt.exercise.muscleGroup) }}</span>
                              </span>
                              <span class="flex-shrink-0 text-xs font-bold text-accent">{{ t('picker.swap') }}</span>
                          </button>
                          <button type="button" @click="openExerciseInfo(alt.exercise.id, 'catalog')" class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-accent" :aria-label="t('picker.info', { name: exerciseName(alt.exercise) })">
                              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M12 11v5"/><circle cx="12" cy="7.75" r="0.6" fill="currentColor"/></svg>
                          </button>
                      </li>
                      <li class="px-2 pb-1 pt-4 text-tiny font-bold caps text-slate-400 tracking-label" role="presentation">{{ t('picker.allExercises') }}</li>
                  </template>
                  <template v-if="browsing">
                      <li class="px-2 pb-3 pt-1" role="presentation">
                          <h3 v-if="replacing" class="mb-2 font-bold text-white">{{ t('picker.zoneQuestion') }}</h3>
                          <div class="flex flex-wrap gap-2">
                              <button v-for="z in ZONES" :key="z" type="button" @click="togglePickerZone(z)" class="chip" :class="pickerZones.includes(z) ? 'chip-active' : 'chip-idle'"
                                      :aria-pressed="pickerZones.includes(z)" :data-zone="z">{{ t(`zones.${z}`) }}</button>
                          </div>
                      </li>
                      <template v-for="group in pickerGroups" :key="group.zone ?? 'own'">
                          <li v-if="group.zone && pickerZones.length !== 1" class="px-2 pb-1 pt-4 text-tiny font-bold caps text-slate-400 tracking-label" role="presentation">{{ t(`zones.${group.zone}`) }}</li>
                          <template v-for="family in group.families" :key="family.id">
                              <!-- Nur eine Variante: gleich die Übung zeigen statt eines leeren Zwischenschritts -->
                              <PickerRow v-if="family.items.length === 1" v-bind="family.items[0]" />
                              <template v-else>
                                  <li role="presentation">
                                      <button type="button" @click="pickerFamily = pickerFamily === family.id ? null : family.id" :aria-expanded="pickerFamily === family.id" :data-family="family.key"
                                              class="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-white/5">
                                          <span class="min-w-0 flex-1">
                                              <span class="block font-bold leading-snug text-white">{{ t(`families.${family.key}`) }}</span>
                                              <span class="block truncate font-mono text-[11px] text-slate-500">{{ family.items.map(({ e }) => exerciseName(e)).join(', ') }}</span>
                                          </span>
                                          <span v-if="family.picked" class="flex h-6 min-w-[1.5rem] flex-shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-bold text-on-accent" :aria-label="tn('picker.add', family.picked)">{{ family.picked }}</span>
                                          <span class="flex-shrink-0 font-mono text-xs text-slate-400">{{ family.items.length }}</span>
                                          <svg class="mr-3 h-4 w-4 flex-shrink-0 text-slate-400 transition-transform" :class="{ 'rotate-180': pickerFamily === family.id }" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>
                                      </button>
                                  </li>
                                  <li v-if="pickerFamily === family.id" role="presentation">
                                      <ul class="mb-2 ml-3 border-l border-white/10 pl-2" role="group" :aria-label="t(`families.${family.key}`)">
                                          <PickerRow v-for="item in family.items" :key="item.e.id" v-bind="item" />
                                      </ul>
                                  </li>
                              </template>
                          </template>
                      </template>
                  </template>
                  <template v-else>
                      <PickerRow v-for="item in pickerResults" :key="item.e.id" v-bind="item" />
                  </template>
                  <li v-if="browsing ? !pickerGroups.length : !pickerResults.length" class="px-4 py-10 text-center text-sm text-slate-500">
                      <template v-if="homeOnly">
                          {{ t('homeFilter.empty') }}
                          <button type="button" @click="homeOnly = false" class="mx-auto mt-2 block min-h-[2.75rem] px-4 font-bold text-accent" data-test="picker-home-off">{{ t('homeFilter.off') }}</button>
                      </template>
                      <template v-else>{{ picker.query.trim() ? t('picker.noResults', { query: picker.query.trim() }) : picker.filter === 'recent' ? t('picker.noRecent') : t('picker.noFavorites') }}</template>
                  </li>
                  <li class="px-2 pt-2">
                      <button type="button" @click="createCustom" class="w-full rounded-xl border border-dashed border-white/15 px-4 py-3 text-sm text-slate-400 hover:border-accent/50 hover:text-accent">
                          {{ picker.query.trim() ? t('catalog.createNamed', { name: picker.query.trim() }) : t('catalog.customExercise') }}
                      </button>
                  </li>
              </ul>

              <div v-if="!replacing" class="border-t border-white/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <button type="button" @click="confirmPicker" :disabled="!picker.selected.length" data-test="picker-add" class="btn-primary w-full rounded-xl py-4 text-sm">
                      {{ picker.selected.length ? tn('picker.add', picker.selected.length) : t('picker.choose') }}
                  </button>
              </div>
          </div>
      </div>
  </transition>
</template>
