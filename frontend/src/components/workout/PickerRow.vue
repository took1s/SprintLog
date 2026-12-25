<script setup lang="ts">
// Eine Übung in der Auswahl: antippen = auswählen, "i" = Animation und Technik.
import { computed } from 'vue';
import { t } from '@/i18n';
import { exerciseName, muscleName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import type { Exercise } from '@/types';

const props = defineProps<{ e: Exercise; inWorkout: boolean }>();
const app = useAppStore();
const { lastSetLabel, openExerciseInfo, togglePicked } = app;
const picked = computed(() => app.picker.selected.includes(props.e.id));
</script>

<template>
  <li class="flex items-center gap-1">
      <button type="button" role="option" :aria-selected="picked" :disabled="inWorkout" @click="togglePicked(e.id)"
              class="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-white/5 disabled:opacity-50" :data-pick="e.id">
          <span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors"
                :class="picked || inWorkout ? 'border-accent bg-accent text-on-accent' : 'border-white/45'" aria-hidden="true">
              <svg v-if="picked || inWorkout" class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
          </span>
          <span class="min-w-0 flex-1">
              <!-- Zwei Zeilen statt Abschneiden: Varianten unterscheiden sich oft erst am Ende -->
              <span class="line-clamp-2 break-words font-bold leading-snug text-white">{{ exerciseName(e) }}</span>
              <span class="block truncate font-mono text-[11px] text-slate-500">
                  {{ muscleName(e.muscleGroup) }}<template v-if="inWorkout"> · {{ t('picker.inWorkout') }}</template><template v-else-if="lastSetLabel(e)"> · {{ lastSetLabel(e) }}</template>
              </span>
          </span>
      </button>
      <!-- Was macht die Übung? Info-Seite mit Animation und Technik -->
      <button type="button" @click="openExerciseInfo(e.id, 'picker')" class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-accent"
              :aria-label="t('picker.info', { name: exerciseName(e) })" :data-info="e.id">
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M12 11v5"/><circle cx="12" cy="7.75" r="0.6" fill="currentColor"/></svg>
      </button>
  </li>
</template>
