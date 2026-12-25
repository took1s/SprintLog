<script setup lang="ts">
// Worte des Trainers unter der Woche: Urteil des Tages (wenn oben der Name der Einheit steht), Motivationszeile, "Warum".
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAppStore } from '@/stores/app';
import type { Reason } from '@/lib/coach';

/** verdict: Titel und Text des Urteils zeigen - nicht nötig, wenn sie schon die Überschrift sind. */
defineProps<{ verdict: boolean }>();
const { coach, startLine } = storeToRefs(useAppStore());

function reasonText(r: Reason): string {
  switch (r.key) {
    case 'readinessLow':
    case 'readinessGood': return t(`coach.reasons.${r.key}`, { value: r.value });
    case 'notRecovered': return t('coach.reasons.notRecovered', { region: t(`recovery.regions.${r.region}`), percent: r.percent });
    case 'longBreak': return t('coach.reasons.longBreak', { days: r.days });
    case 'planNext': return t('coach.reasons.planNext', { day: r.day });
    default: return t(`coach.reasons.${r.key}`);
  }
}
const reasons = computed(() => coach.value.reasons.map(reasonText));
const showWhy = ref(false);
/** Motivationszeile nur, wenn sie nicht dasselbe sagt wie das Urteil (Ruhe-/Spiel-/Reha-Tag haben dort schon ihren Satz). */
const line = computed(() => (['rest', 'match', 'rehab'].includes(coach.value.kind) ? '' : startLine.value));
</script>

<template>
  <div v-if="verdict || line || reasons.length" class="coach-note" data-test="coach-note">
      <template v-if="verdict">
          <p class="coach-note-title">{{ t(`coach.kinds.${coach.kind}.title`) }}</p>
          <p data-test="coach-text">{{ coach.noPlan ? t('coach.noPlanToday') : t(`coach.kinds.${coach.kind}.text`) }}</p>
      </template>
      <p v-if="line" class="text-slate-400" data-test="start-line">{{ line }}</p>
      <button v-if="reasons.length" type="button" class="inline-flex min-h-[2.75rem] items-center gap-1 text-[13px] font-semibold text-slate-400 hover:text-white" :aria-expanded="showWhy" data-test="coach-why" @click="showWhy = !showWhy">
          {{ t('coach.why') }}
          <svg class="h-3.5 w-3.5 transition-transform" :class="{ 'rotate-180': showWhy }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>
      </button>
      <transition name="expand">
          <div v-if="showWhy" class="expand-wrap">
              <ul class="space-y-1 text-[13px] leading-snug text-slate-300" :aria-label="t('coach.why')"><li v-for="r in reasons" :key="r">{{ r }}</li></ul>
          </div>
      </transition>
  </div>
</template>
