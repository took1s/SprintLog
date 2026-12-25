<script setup lang="ts">
// "Video ansehen": öffnet die YouTube-Suche zur Übung in einem neuen Fenster, die Einheit läuft weiter.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { exerciseName } from '@/i18n/content';
import { videoSearchUrl } from '@/lib/exerciseVideo';
import { useAppStore } from '@/stores/app';
import { useUiStore } from '@/stores/ui';
import type { Exercise } from '@/types';

const props = defineProps<{ exercise: Exercise }>();
const { online } = storeToRefs(useAppStore());
const url = computed(() => videoSearchUrl(exerciseName(props.exercise), t('info.videoQuery')));

/** Ohne Netz bliebe nur eine leere Seite: lieber sagen, woran es liegt. */
function open(e: MouseEvent) {
  if (online.value) return;
  e.preventDefault();
  useUiStore().toast(t('info.videoOffline'), 'info');
}
</script>

<template>
  <a :href="url" target="_blank" rel="noopener noreferrer" @click="open" :aria-label="t('info.videoAria', { name: exerciseName(exercise) })" data-test="info-video"
     class="inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-slate-200">
      <svg class="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>
      {{ t('info.video') }}
  </a>
</template>
