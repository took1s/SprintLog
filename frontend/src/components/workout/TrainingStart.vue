<script setup lang="ts">
// Bereich Training ohne laufende Einheit: Umschalter Gym/Platz und die Wege in eine Einheit.
// Was heute dran ist (Plan-Tag, Coach), steht auf dem Startbildschirm - hier geht es nur ums Loslegen.
import { computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { exerciseName } from '@/i18n/content';
import { useAppStore, MATCH, type TrainingArea } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';
import { formatRelative } from '@/lib/format';
import AppIcon from '@/components/AppIcon.vue';
import CoachHint from '@/components/CoachHint.vue';
import TeamIcon from '@/components/TeamIcon.vue';

const app = useAppStore();
const { allWorkouts, area, clockDate, exercisesById, teamLoggedToday, todayPlan } = storeToRefs(app);
const { football } = storeToRefs(useOnboardingStore());
// Ohne Fußball gibt es keinen Umschalter - dann darf auch kein "Platz" hängen bleiben
watch([football, area], () => { if (!football.value) area.value = 'Gym'; }, { immediate: true });
const { openMatchModal, openTeamModal, repeatWorkout, startWorkout } = app;

const AREAS = [{ key: 'Gym', label: 'nav.gym', icon: 'gym' }, { key: 'Football', label: 'nav.field', icon: 'field' }] as const satisfies readonly { key: TrainingArea; label: string; icon: string }[];

/** Server-Sätze tragen keine Kategorie - sie kommt aus dem Katalog. */
const categoryOf = (s: { exerciseId?: number | null; category?: string }) => (s.exerciseId != null ? exercisesById.value.get(s.exerciseId)?.category : undefined) ?? s.category ?? 'Gym';
const lastWorkout = computed(() => allWorkouts.value
  .filter((w) => w.workoutType !== MATCH && (w.sets ?? []).some((s) => !football.value || categoryOf(s) === area.value))
  .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] ?? null);
const lastSummary = computed(() => {
  const w = lastWorkout.value;
  if (!w) return '';
  const names = [...new Set((w.sets ?? []).map((s) => exerciseName(s.exerciseId ?? null, s.exerciseName ?? s.name)))];
  return names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
});
const teamOpen = computed(() => !!todayPlan.value?.team && !teamLoggedToday.value);
</script>

<template>
  <section class="mb-6" data-test="training-start">
      <div v-if="football" class="mb-4 flex gap-1 rounded-2xl bg-white/5 p-1" role="radiogroup" :aria-label="t('start.area')" data-test="area-switch">
          <button v-for="a in AREAS" :key="a.key" type="button" role="radio" :aria-checked="area === a.key" :data-area="a.key" @click="area = a.key"
                  class="flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 rounded-xl text-sm font-bold transition-colors" :class="area === a.key ? 'bg-surface text-white shadow-sm' : 'text-slate-400'">
              <AppIcon :name="a.icon" class="h-5 w-5" />{{ t(a.label) }}
          </button>
      </div>

      <button type="button" class="today-cta justify-center" data-test="start-empty" @click="startWorkout">
          <span class="text-xl leading-none" aria-hidden="true">+</span> <span class="text-base font-bold">{{ t('start.empty') }}</span>
      </button>
      <button v-if="lastWorkout" type="button" class="today-next mt-2" data-test="start-repeat" @click="repeatWorkout(lastWorkout)">
          <svg class="h-5 w-5 flex-shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 12a8 8 0 0113.7-5.7L20 8.6M20 4v4.6h-4.6M20 12a8 8 0 01-13.7 5.7L4 15.4M4 20v-4.6h4.6"/></svg>
          <span class="min-w-0 flex-1 text-left">
              <span class="block text-sm font-bold">{{ t('start.repeat') }}</span>
              <span class="line-clamp-2 break-words text-xs text-slate-400">{{ formatRelative(lastWorkout.date, clockDate) }} · {{ lastSummary }}</span>
          </span>
      </button>

      <CoachHint v-if="football && area === 'Football'" id="field" class="mt-3 !mb-0" />
      <!-- Platz: Spiel und Mannschaftstraining ohne Sätze erfassen (zählen über Minuten × sRPE in die Last) -->
      <div v-if="football && area === 'Football'" class="mt-3 grid grid-cols-2 gap-3">
          <button type="button" @click="openMatchModal()" data-test="log-match"
                  class="glass-panel flex min-w-0 flex-col items-start rounded-2xl px-4 py-4 text-left transition-colors hover:border-accent/60">
              <span class="display text-lg leading-tight text-white">{{ t('match.log') }}</span>
              <span class="mt-1 font-mono text-tiny text-slate-400">{{ t('match.infoShort') }}</span>
          </button>
          <button type="button" @click="openTeamModal()" data-test="log-team"
                  class="glass-panel relative flex min-w-0 flex-col items-start rounded-2xl px-4 py-4 text-left transition-colors hover:border-accent/60"
                  :class="teamOpen ? 'border-accent/60' : ''">
              <span class="display flex max-w-full items-center gap-1.5 text-lg leading-tight text-white"><TeamIcon class="hidden h-5 w-5 flex-shrink-0 text-accent min-[360px]:block" /><span class="min-w-0">{{ t('team.log') }}</span></span>
              <span class="mt-1 font-mono text-tiny" :class="teamOpen ? 'font-bold text-accent' : 'text-slate-400'">
                  {{ todayPlan?.team ? (teamLoggedToday ? t('team.loggedToday') : t('team.today')) : t('team.infoShort') }}
              </span>
          </button>
      </div>
  </section>
</template>
