<script setup lang="ts">
// «Тренировка» ohne laufende Einheit: Bild nach dem Schwerpunkt, Name der Einheit, Startknopf, letztes Ergebnis der ersten Übung,
// darunter die übrigen Wege hinein.
// Der Übungskatalog (mit Umschalter Gym/Platz) ist eine Unterseite hinter der Suchzeile. Bewusst ohne Übergang und ohne
// Fenster: Transform/Opacity über den ganzen Katalog brachte Safari auf dem iPhone zum Absturz.
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { dayName, exerciseName } from '@/i18n/content';
import { useAppStore, MATCH, type TrainingArea } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';
import { usePlannedStore } from '@/stores/planned';
import { describeSet, formatRelative } from '@/lib/format';
import { mdLighter } from '@/lib/matchDayText';
import { pictureFor } from '@/lib/picture';
import { exerciseTrends, sparkPoints } from '@/lib/progress';
import { appearance, isSky } from '@/lib/theme';
import { headingSize, plainName, useTodaySession } from '@/lib/todaySession';
import { previousSets, usualMinutes } from '@/lib/workout';
import AppIcon from '@/components/AppIcon.vue';
import CoachHint from '@/components/CoachHint.vue';
import ExerciseCatalog from '@/components/ExerciseCatalog.vue';
import PagePicture from '@/components/decor/PagePicture.vue';
import TeamIcon from '@/components/TeamIcon.vue';

const app = useAppStore();
const { activeProgram, allWorkouts, area, clockDate, coach, exercisesById, nextPlanKicker, records, search, teamLoggedToday, todayPlan } = storeToRefs(app);
const { openMatchModal, openProgress, openTeamModal, repeatWorkout, startProgramDay, startWorkout } = app;
const planned = usePlannedStore();
const { football } = storeToRefs(useOnboardingStore());
// Ohne Fußball gibt es keinen Umschalter - dann darf auch kein "Platz" hängen bleiben
watch([football, area], () => { if (!football.value) area.value = 'Gym'; }, { immediate: true });

const AREAS = [{ key: 'Gym', label: 'nav.gym', icon: 'gym' }, { key: 'Football', label: 'nav.field', icon: 'field' }] as const satisfies readonly { key: TrainingArea; label: string; icon: string }[];

// ---------- Einheit des Tages ----------
const { first, md, mdAdjust, mode, next, replacement, restInstead } = useTodaySession();
/** Nichts Vorbereitetes: der Startknopf öffnet die Übungsauswahl (wie "Leer"). */
const blank = computed(() => !replacement.value && !next.value);
/** Plan-Tag ist heute nicht dran (Ruhetag, Spiel, Team): startbar, aber ohne Signalfarbe. */
const quiet = computed(() => mode.value === 'verdict' && !blank.value);
const heading = computed(() => {
  if (replacement.value) return replacement.value.title;
  if (next.value) return plainName(dayName(activeProgram.value, next.value));
  return first.value ? t('start.first.title') : t('start.title');
});
const details = computed(() => {
  const verdict = coach.value.kind === 'train' ? '' : t(`coach.kinds.${coach.value.kind}.title`);
  if (mode.value === 'replacement') return t('planned.replaceKicker');
  if (mode.value === 'plan') return mdLighter(md.value?.label, mdAdjust.value) || (coach.value.kind === 'light' ? verdict : '');
  if (blank.value) return first.value ? t('start.first.text') : verdict;
  return [verdict, restInstead.value ? t('start.planRest') : nextPlanKicker.value].filter(Boolean).join(' · ');
});
const count = computed(() => (replacement.value ?? next.value)?.exercises.length ?? 0);
/** Nur, wenn dieser Plan-Tag schon trainiert wurde - sonst raten wir keine Zeit. */
const minutes = computed(() => (next.value ? usualMinutes(allWorkouts.value, next.value.id) : null));
const facts = computed(() => [count.value ? tn('units.exercises', count.value) : '', minutes.value ? `~${minutes.value} ${t('units.min')}` : ''].filter(Boolean).join(' · '));
const exercises = computed(() => (replacement.value ?? next.value)?.exercises ?? []);
/** Ohne vorbereitete Einheit: am Spiel- und Mannschaftstag der Platz, sonst das allgemeine Bild. */
const picture = computed(() => {
  if (blank.value) return football.value && (md.value?.label === 'MD' || todayPlan.value?.team) ? 'field' : 'general';
  return pictureFor(exercises.value.map((e) => ({ ...exercisesById.value.get(e.exerciseId), sets: e.sets })));
});
/** Erste Übung, die schon einmal gemacht wurde: letzter Arbeitssatz und Verlauf. */
const last = computed(() => {
  for (const { exerciseId } of exercises.value) {
    const previous = previousSets(allWorkouts.value, exerciseId);
    const set = previous.filter((s) => !s.isWarmup).at(-1);
    if (!set) continue;
    const exercise = exercisesById.value.get(exerciseId);
    const record = records.value.get(`id:${exerciseId}`);
    const recent = record ? exerciseTrends([record], allWorkouts.value, clockDate.value)[0]?.recent ?? [] : [];
    return { key: `id:${exerciseId}`, name: exerciseName(exerciseId, exercise?.name ?? set.exerciseName), value: describeSet(set, exercise?.trackingType), line: recent.length > 1 ? sparkPoints(recent, 96, 32, 3) : '' };
  }
  return null;
});
const startLabel = computed(() => [`${t('start.begin')}: ${blank.value ? t('start.quick.emptyFull') : heading.value}`, count.value ? tn('units.exercises', count.value) : '', minutes.value ? t('start.usually', { n: minutes.value }) : ''].filter(Boolean).join(', '));
function begin() {
  if (replacement.value) void planned.start(replacement.value.clientId);
  else if (next.value) void startProgramDay(next.value);
  else void startWorkout();
}

// ---------- Übrige Wege ----------
const lastWorkout = computed(() => allWorkouts.value
  .filter((w) => w.workoutType !== MATCH && (w.sets ?? []).length)
  .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] ?? null);
const lastWhen = computed(() => (lastWorkout.value ? formatRelative(lastWorkout.value.date, clockDate.value) : ''));
const lastSummary = computed(() => {
  const names = [...new Set((lastWorkout.value?.sets ?? []).map((s) => exerciseName(s.exerciseId ?? null, s.exerciseName ?? s.name)))];
  return names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
});
const teamOpen = computed(() => !!todayPlan.value?.team && !teamLoggedToday.value);

// ---------- Katalog ----------
const catalogOpen = ref(false);
const root = useTemplateRef<HTMLElement>('root');
async function openCatalog() {
  catalogOpen.value = true;
  await nextTick();
  window.scrollTo(0, 0);
  // Noch im selben Tippen: nur dann öffnet iOS die Tastatur
  root.value?.querySelector<HTMLInputElement>('input[type=search]')?.focus({ preventScroll: true });
}
async function closeCatalog() {
  catalogOpen.value = false;
  search.value = '';
  await nextTick();
  window.scrollTo(0, 0);
  root.value?.querySelector<HTMLElement>('[data-test=open-catalog]')?.focus({ preventScroll: true });
}
</script>

<template>
  <section ref="root" :class="catalogOpen ? 'mb-6' : 'frame'" data-test="training-start">
      <template v-if="catalogOpen">
          <div class="mb-3 flex items-center gap-1">
              <button type="button" class="-ml-3 flex h-11 w-11 flex-shrink-0 items-center justify-center text-white" :aria-label="t('onboarding.back')" data-back data-test="catalog-back" @click="closeCatalog">
                  <AppIcon name="back" class="h-6 w-6" />
              </button>
              <h1 class="display min-w-0 text-2xl leading-tight text-white">{{ t('catalog.title') }}</h1>
          </div>
          <div v-if="football" class="mb-3 flex gap-1 rounded-2xl bg-white/5 p-1" role="radiogroup" :aria-label="t('start.area')" data-test="area-switch">
              <button v-for="a in AREAS" :key="a.key" type="button" role="radio" :aria-checked="area === a.key" :data-area="a.key" @click="area = a.key"
                      class="flex min-h-[2.75rem] flex-1 items-center justify-center gap-2 rounded-xl text-sm font-bold transition-colors" :class="area === a.key ? 'bg-surface text-white shadow-sm' : 'text-slate-400'">
                  <AppIcon :name="a.icon" class="h-5 w-5" />{{ t(a.label) }}
              </button>
          </div>
          <ExerciseCatalog />
      </template>

      <template v-else>
        <div class="frame-top pic-top training-top">
          <PagePicture v-if="isSky(appearance.theme)" :name="picture" />
          <div class="pic-text">
              <h1 class="today-title display" :class="headingSize(heading)" data-test="training-title">{{ heading }}</h1>
              <p v-if="facts" class="today-text" data-test="training-facts">{{ facts }}</p>
              <p v-if="details" :class="facts ? 'today-md' : 'today-text'" data-test="training-details">{{ details }}</p>
          </div>
          <button type="button" class="today-cta" :class="{ 'is-quiet': quiet }" :aria-label="startLabel" data-test="start-session" @click="begin">{{ t('start.begin') }}</button>
          <button v-if="last" type="button" class="last-result" data-test="last-result" @click="openProgress(last.key)">
              <span class="min-w-0 flex-1"><span class="block truncate">{{ t('start.last') }} · {{ last.name }}</span><b>{{ last.value }}</b></span>
              <svg v-if="last.line" viewBox="0 0 96 32" aria-hidden="true"><polyline :points="last.line" /></svg>
          </button>
        </div>
        <div class="frame-sheet is-low">
          <div class="quick-grid">
              <button v-if="lastWorkout" type="button" class="quick" :aria-label="`${t('start.repeat')}: ${lastWhen}, ${lastSummary}`" data-test="start-repeat" @click="repeatWorkout(lastWorkout)">
                  <AppIcon name="repeat" class="quick-icon" /><span><b>{{ t('start.quick.repeat') }}</b><small>{{ lastWhen }}</small></span>
              </button>
              <button v-if="!blank" type="button" class="quick" :aria-label="t('start.quick.emptyFull')" data-test="start-empty" @click="startWorkout">
                  <AppIcon name="plus" class="quick-icon" /><span><b>{{ t('start.quick.empty') }}</b><small>{{ t('start.quick.noPlan') }}</small></span>
              </button>
              <!-- Spiel und Mannschaftstraining ohne Sätze erfassen (zählen über Minuten × sRPE in die Last) -->
              <template v-if="football">
                  <button type="button" class="quick" :aria-label="t('match.log')" data-test="log-match" @click="openMatchModal()">
                      <AppIcon name="match" class="quick-icon" /><span><b>{{ t('start.quick.match') }}</b><small>{{ t('start.quick.log') }}</small></span>
                  </button>
                  <button type="button" class="quick" :class="{ 'is-due': teamOpen }" :aria-label="`${t('team.log')}${teamOpen ? `: ${t('team.today')}` : teamLoggedToday ? `: ${t('team.loggedToday')}` : ''}`" data-test="log-team" @click="openTeamModal()">
                      <TeamIcon class="quick-icon" /><span><b>{{ t('start.quick.team') }}</b><small>{{ teamOpen ? t('start.quick.teamToday') : teamLoggedToday ? t('start.quick.teamLogged') : t('start.quick.log') }}</small></span>
                  </button>
              </template>
          </div>

          <button type="button" class="find-row" data-test="open-catalog" @click="openCatalog">
              <AppIcon name="search" class="h-6 w-6 flex-shrink-0" />{{ t('start.find') }}
          </button>
          <CoachHint v-if="football" id="field" class="mt-4 !mb-0" />
        </div>
      </template>
  </section>
</template>
