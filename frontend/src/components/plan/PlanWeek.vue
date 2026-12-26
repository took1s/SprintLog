<script setup lang="ts">
// Bild der Kabine, die Woche als sieben Kacheln (Datum und Zeichen), darunter nur der gewählte Tag: was dran ist,
// - heute - «Начать» und die Übungen. Was ein Tag enthält, rechnet lib/planWeek.ts.
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import { formatNumber } from '@/lib/format';
import { categoryName, dayName, exerciseName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { usePlannedStore } from '@/stores/planned';
import { mdLighter } from '@/lib/matchDayText';
import { groupSetsByExercise, isWorkingSet } from '@/lib/analytics';
import { isMissed, planWeek, weekProgress, type PlanWeekDay, type WeekEvent } from '@/lib/planWeek';
import { cycleWeek, prescriptionText, weekdayHints, type EffectivePrescription } from '@/lib/program';
import { localDay } from '@/lib/wellness';
import { appearance, isSky } from '@/lib/theme';
import AppIcon from '@/components/AppIcon.vue';
import PagePicture from '@/components/decor/PagePicture.vue';
import TeamIcon from '@/components/TeamIcon.vue';

const app = useAppStore();
const planned = usePlannedStore();
const { activeProgram, allWorkouts, clockDate, isDeloadNow, programInfo, todayPlan } = storeToRefs(app);
const emit = defineEmits<{ library: [] }>();

const today = computed(() => localDay(clockDate.value));
const days = computed(() => planWeek({
  now: clockDate.value, program: activeProgram.value, status: programInfo.value, workouts: allWorkouts.value, planned: planned.items,
  trackingType: (id) => app.exerciseFor(id)?.trackingType,
}));

/** null = heute. Ein Tag der alten Woche (App über Mitternacht am Sonntag offen) fällt von selbst auf heute zurück. */
const picked = ref<string | null>(null);
const selected = computed(() => days.value.find((d) => d.day === picked.value) ?? days.value.find((d) => d.isToday)!);
const pick = (d: PlanWeekDay) => { picked.value = d.isToday ? null : d.day; };

const week = computed(() => programInfo.value?.week ?? 0);
const weekTitle = computed(() => {
  const p = activeProgram.value;
  return p && week.value ? t('plan.weekOf', { week: Math.min(week.value, p.weeks), weeks: p.weeks }) : t('week.aria');
});
const cycle = computed(() => {
  const p = activeProgram.value;
  return p?.cycleWeeks && week.value ? t('plan.cycleWeek', { week: cycleWeek(p, week.value), cycle: p.cycleWeeks }) : '';
});
const progress = computed(() => {
  const { done, total } = weekProgress(days.value);
  return total ? t('plan.week.progress', { done, total }) : '';
});
const weekLine = computed(() => [progress.value, cycle.value].filter(Boolean).join(' · '));

const short = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'short' }).replace('.', '').slice(0, 2);
const long = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
/** "Push (Fr, MD-2)" -> "Push": der Wochentag steht schon an der Kachel. */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, (part) => (weekdayHints(part).length ? '' : part)) || name;

function title(e: WeekEvent): string {
  if (e.kind === 'match') return t('week.match');
  if (e.kind === 'team') return t('schedule.kind.team');
  if (e.kind === 'extra') return e.item.title;
  if (e.kind === 'plan') return e.day ? plainName(dayName(activeProgram.value, e.day)) : t('schedule.kind.training');
  if (e.item) return e.item.title;
  const day = activeProgram.value?.days.find((d) => d.id === e.workout.programDayId);
  if (day) return plainName(dayName(activeProgram.value, day));
  return e.workout.workoutType === 'Match' ? t('categories.Match') : e.workout.workoutType === 'Team' ? t('schedule.kind.team') : categoryName(e.workout.workoutType);
}

interface Row { key: string; name: string; dose: string }
/** Nur Sätze × Wiederholungen; Pause, Anstrengung und Hinweise stehen im ganzen Programm und in der Einheit selbst. */
const dose = (x: EffectivePrescription) => prescriptionText({ ...x, percentOf1Rm: null, targetRpe: null, restSeconds: null });
function rows(e: WeekEvent): Row[] {
  if (e.kind === 'plan') return e.exercises.map((x, i) => ({ key: `p${x.id ?? i}`, name: exerciseName(x.exerciseId, x.exerciseName), dose: dose(x) }));
  if (e.kind === 'extra') {
    return e.item.exercises.map((x, i) => {
      const ex = app.exerciseFor(x.exerciseId);
      return { key: `x${i}`, name: exerciseName(ex ?? x.exerciseId), dose: `${prescriptionText({ ...x, targetRpe: null, trackingType: ex?.trackingType })}${x.weight ? ` · ${formatNumber(x.weight, 1)}\u00a0${t('units.kg')}` : ''}` };
    });
  }
  if (e.kind === 'logged') {
    return groupSetsByExercise(e.workout.sets.filter(isWorkingSet)).map((g) => ({
      key: g.key, name: exerciseName(app.exerciseFor(g.exerciseId ?? 0) ?? g.exerciseId, g.name), dose: tn('units.sets', g.sets.length),
    }));
  }
  return [];
}
/** Kurze Zeile unter dem Namen: Umfang, Dauer, Besonderheiten. */
function details(e: WeekEvent, d: PlanWeekDay): string {
  const count = rows(e).length;
  const minutes = e.kind === 'logged' ? Math.round((e.workout.durationSeconds ?? 0) / 60) : 0;
  return [
    count ? tn('units.exercises', count) : '',
    e.sets ? tn('units.sets', e.sets) : '',
    minutes ? `${minutes}\u00a0${t('units.min')}` : '',
    e.kind === 'extra' && e.item.replacesPlan ? t('planned.replacedBadge') : '',
    e.kind === 'extra' && e.item.source === 'coach' ? t('planned.byCoach') : '',
    isMissed(e, d, today.value) ? t('plan.week.notLogged') : '',
  ].filter(Boolean).join(' · ');
}
/** Warum heute weniger Sätze. */
const lighter = (e: WeekEvent) => (e.kind === 'plan' && e.lighter ? mdLighter(e.lighter.label, e.lighter.pct) : '');
const heading = (d: PlanWeekDay) => (d.isToday ? t('week.today') : long(d.date));
function describe(d: PlanWeekDay): string {
  if (!d.events.length) return t('week.rest');
  return d.events.map((e) => [title(e), details(e, d), lighter(e)].filter(Boolean).join(', ')).join('; ');
}

const canStart = (e: WeekEvent) => (e.kind === 'plan' && !!e.day) || (e.kind === 'extra' && e.item.status === 'planned');
function start(e: WeekEvent) {
  if (e.kind === 'plan' && e.day) void app.startProgramDay(e.day);
  else if (e.kind === 'extra') void planned.start(e.item.clientId);
}
function icon(d: PlanWeekDay) {
  if (d.mark === 'match') return 'match';
  if (d.mark === 'more') return 'plus';
  const e = d.events[0];
  return (e?.kind === 'logged' ? e.workout.workoutType : e?.kind === 'extra' ? e.item.category : null) === 'Football' ? 'field' : 'gym';
}
/** Eine Hauptaktion: die erste startbare Einheit von heute. Alles andere ist ein ruhiger Knopf. */
const primary = computed(() => (selected.value.isToday ? selected.value.events.find(canStart) ?? null : null));

/** Ruhetag heute: wann es weitergeht. */
const restNext = computed(() => {
  const next = selected.value.isToday ? todayPlan.value?.nextTrainingAfterToday : null;
  return next ? t('plan.week.restNext', { day: next.toLocaleDateString(intlLocale(), { weekday: 'long' }) }) : '';
});
/** Ohne Plan ist ein leerer Tag kein Ruhetag, sondern die Stelle, an der der Plan fehlt. */
const noPlan = computed(() => !activeProgram.value && selected.value.isToday && !selected.value.events.length);
</script>

<template>
  <div class="frame" data-test="plan-week">
    <div class="frame-top pic-top plan-top">
      <PagePicture v-if="isSky(appearance.theme)" name="plan" />
      <div class="pic-text">
          <h1 class="today-title display" data-test="plan-week-title">{{ weekTitle }}</h1>
          <p v-if="weekLine || isDeloadNow" class="today-text" data-test="plan-week-line">{{ weekLine }}<template v-if="isDeloadNow">{{ weekLine ? ' · ' : '' }}<span data-test="deload-badge">{{ t('plan.deloadWeek') }}</span></template></p>
      </div>

      <div class="pw-days" role="group" :aria-label="t('week.aria')">
          <button v-for="d in days" :key="d.day" type="button" class="pw-day" :class="{ 'is-today': d.isToday, 'is-selected': d.day === selected.day }" :data-day="d.day" :data-tone="d.tone" :data-mark="d.mark"
                  :aria-pressed="d.day === selected.day" :aria-label="`${long(d.date)}: ${describe(d)}`" @click="pick(d)">
              <span class="pw-name" aria-hidden="true">{{ short(d.date) }}</span>
              <b class="pw-number" aria-hidden="true">{{ d.date.getDate() }}</b>
              <TeamIcon v-if="d.mark === 'team'" class="pw-icon" />
              <AppIcon v-else-if="d.events.length" :name="icon(d)" class="pw-icon" />
              <span v-else class="pw-icon is-rest" aria-hidden="true"></span>
          </button>
      </div>
    </div>
    <div class="frame-sheet" :class="{ 'has-session': app.sessionActive }">
      <slot name="hint" />
      <div aria-live="polite" data-test="plan-day">
          <template v-if="noPlan">
              <h2 class="pw-title display">{{ t('plan.week.noPlanTitle') }}</h2>
              <p class="pw-sub">{{ t('plan.week.noPlanText') }}</p>
              <button type="button" class="today-cta pw-go" data-test="open-builder" @click="app.openPlanBuilder()">{{ t('coach.buildPlan') }}</button>
              <button type="button" class="pw-quiet" data-test="open-library" @click="emit('library')">{{ t('plan.startProgram') }}</button>
          </template>
          <template v-else-if="!selected.events.length">
              <h2 class="pw-title display">{{ t('schedule.kind.rest') }}</h2>
              <p class="pw-sub"><span class="pw-date">{{ heading(selected) }}</span><template v-if="restNext"> · {{ restNext }}</template></p>
          </template>
          <article v-for="(e, i) in selected.events" v-else :key="`${selected.day}-${i}`" class="pw-event" :data-event="e.kind">
              <component :is="i ? 'h3' : 'h2'" class="pw-title display" :class="{ 'is-second': i }">{{ title(e) }}</component>
              <p class="pw-sub"><span v-if="!i" class="pw-date">{{ heading(selected) }}</span><template v-if="!i && details(e, selected)"> · </template>{{ details(e, selected) }}</p>
              <p v-if="lighter(e)" class="pw-sub" data-test="plan-lighter">{{ lighter(e) }}</p>
              <button v-if="e === primary" type="button" class="today-cta pw-go" :aria-label="`${t('start.begin')}: ${title(e)}`" data-test="plan-start" @click="start(e)">{{ t('start.begin') }}</button>
              <button v-else-if="canStart(e)" type="button" class="pw-quiet" :aria-label="`${t('plan.week.startToday')}: ${title(e)}`" data-test="plan-start-other" @click="start(e)">{{ t('plan.week.startToday') }}</button>
              <ul v-if="rows(e).length" class="pw-list">
                  <li v-for="r in rows(e)" :key="r.key"><span class="pw-ex">{{ r.name }}</span><b class="pw-dose">{{ r.dose }}</b></li>
              </ul>
          </article>
          <button v-if="!activeProgram && selected.isToday && !noPlan" type="button" class="pw-quiet" data-test="open-builder" @click="app.openPlanBuilder()">{{ t('coach.buildPlan') }}</button>
      </div>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.pw-days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; margin-top: 1.25rem; }
/* Kachel: gefüllt = erledigt, Akzent = heute, Rand = verpasst, sonst ruhig */
.pw-day { display: flex; min-height: 5.75rem; min-width: 0; flex-direction: column; align-items: center; justify-content: space-between; border-radius: 1rem; padding: 0.625rem 0; color: rgb(var(--c-fg)); background: rgb(var(--c-fg) / 0.09); -webkit-tap-highlight-color: transparent; }
.pw-day[data-tone='done'] { color: rgb(var(--c-bg)); background: rgb(var(--c-fg)); }
.pw-day[data-tone='missed'] { background: none; box-shadow: inset 0 0 0 1.5px rgb(var(--c-fg) / 0.42); }
.pw-day.is-today { color: rgb(var(--c-on-accent)); background: rgb(var(--c-accent)); }
.pw-day.is-selected { outline: 2px solid rgb(var(--c-fg)); outline-offset: 2px; }
.pw-day:focus-visible { outline: 3px solid rgb(var(--accent-ring)); outline-offset: 2px; }
.pw-name { font-size: 13px; line-height: 1.2; }
.pw-name::first-letter { text-transform: uppercase; }
.pw-number { font-family: var(--font-num); font-size: 18px; font-weight: 700; line-height: 1.2; }
.pw-icon { height: 20px; width: 20px; flex-shrink: 0; stroke-width: 1.8; }
.pw-icon.is-rest { height: 5px; width: 5px; margin: 7.5px 0; border-radius: 9999px; background: currentColor; opacity: 0.5; }

.pw-event + .pw-event { margin-top: 1.5rem; }
.pw-title { font-size: 1.875rem; line-height: 1.1; color: rgb(var(--c-fg)); overflow-wrap: break-word; hyphens: auto; text-wrap: balance; }
.pw-title.is-second { font-size: 1.25rem; }
.pw-sub { margin-top: 0.375rem; font-size: 15px; line-height: 1.4; color: rgb(var(--c-fg-2)); }
.pw-date { display: inline-block; }
.pw-date::first-letter { text-transform: uppercase; }
.pw-list { margin-top: 0.875rem; }
.pw-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; padding: 6px 0; font-size: 17px; line-height: 1.3; color: rgb(var(--c-fg)); }
.pw-ex { min-width: 0; overflow-wrap: break-word; hyphens: auto; }
.pw-dose { flex-shrink: 0; font-family: var(--font-num); font-size: 18px; font-weight: 700; white-space: nowrap; }
.pw-go { min-height: 3.375rem; justify-content: center; margin-top: 1rem; border-radius: var(--r-pill); padding: 0.5rem 1.25rem; font-size: 17px; font-weight: 700; line-height: 1.2; }
.pw-quiet { display: block; min-height: 2.75rem; width: 100%; margin-top: 0.5rem; font-size: 15px; font-weight: 600; text-align: center; color: rgb(var(--c-fg-2)); text-decoration: underline; text-underline-offset: 4px; }
</style>
