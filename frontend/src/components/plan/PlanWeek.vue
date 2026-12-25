<script setup lang="ts">
// Woche als sieben Balken, darunter nur der gewählte Tag: was dran ist, die Übungen und - heute - «Начать».
// Was ein Tag enthält und wie hoch sein Balken ist, rechnet lib/planWeek.ts.
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import { formatNumber } from '@/lib/format';
import { categoryName, dayName, exerciseName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { usePlannedStore } from '@/stores/planned';
import { groupSetsByExercise, isWorkingSet } from '@/lib/analytics';
import { isMissed, planWeek, type PlanWeekDay, type WeekEvent } from '@/lib/planWeek';
import { cycleWeek, prescriptionText, weekdayHints, type EffectivePrescription } from '@/lib/program';
import { localDay } from '@/lib/wellness';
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

const weekLine = computed(() => {
  const p = activeProgram.value;
  if (!p || !programInfo.value) return '';
  const week = programInfo.value.week;
  return [
    t('plan.weekOf', { week: Math.min(week, p.weeks), weeks: p.weeks }),
    p.cycleWeeks ? t('plan.cycleWeek', { week: cycleWeek(p, week), cycle: p.cycleWeeks }) : '',
  ].filter(Boolean).join(' · ');
});

const short = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'short' }).replace('.', '').slice(0, 2);
const long = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
/** "Push (Fr, MD-2)" -> "Push": der Wochentag steht schon am Balken. */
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
const NEAR_MATCH = { 'MD-1': 'before1', 'MD-2': 'before2', 'MD+1': 'after1', 'MD+2': 'after2' } as const;
/** Warum heute weniger Sätze: in Worten statt "MD-2". */
function lighter(e: WeekEvent): string {
  const near = e.kind === 'plan' && e.lighter ? NEAR_MATCH[e.lighter.label as keyof typeof NEAR_MATCH] : undefined;
  return e.kind === 'plan' && e.lighter && near ? t('plan.week.lighter', { when: t(`plan.week.nearMatch.${near}`), pct: e.lighter.pct }) : '';
}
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
  <div data-test="plan-week">
      <p v-if="weekLine" class="pw-line" data-test="plan-week-line">{{ weekLine }}<template v-if="isDeloadNow"> · <span data-test="deload-badge">{{ t('plan.deloadWeek') }}</span></template></p>

      <div class="pw-bars" :class="{ 'is-empty': days.every((d) => !d.events.length) }" role="group" :aria-label="`${t('week.aria')}. ${t('plan.week.barHint')}`">
          <button v-for="d in days" :key="d.day" type="button" class="pw-day" :class="{ 'is-today': d.isToday, 'is-selected': d.day === selected.day }" :data-day="d.day" :data-tone="d.tone" :data-mark="d.mark"
                  :aria-pressed="d.day === selected.day" :aria-label="`${long(d.date)}: ${describe(d)}`" @click="pick(d)">
              <span class="pw-track" aria-hidden="true">
                  <svg v-if="d.mark === 'match'" class="pw-extra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5l3.2 2.3-1.2 3.7h-4l-1.2-3.7z" fill="currentColor"/></svg>
                  <TeamIcon v-else-if="d.mark === 'team'" class="pw-extra" />
                  <span v-else-if="d.mark === 'more'" class="pw-extra is-plus">+</span>
                  <span class="pw-bar" :style="{ height: `${d.height * 100}%` }"></span>
              </span>
              <span class="pw-name" aria-hidden="true">{{ short(d.date) }}</span>
          </button>
      </div>

      <div class="pw-detail" aria-live="polite" data-test="plan-day">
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
              <ul v-if="rows(e).length" class="pw-list">
                  <li v-for="r in rows(e)" :key="r.key"><span class="pw-ex">{{ r.name }}</span><b class="pw-dose">{{ r.dose }}</b></li>
              </ul>
              <button v-if="e === primary" type="button" class="today-cta pw-go" :aria-label="`${t('start.begin')}: ${title(e)}`" data-test="plan-start" @click="start(e)">{{ t('start.begin') }}</button>
              <button v-else-if="canStart(e)" type="button" class="pw-quiet" :aria-label="`${t('plan.week.startToday')}: ${title(e)}`" data-test="plan-start-other" @click="start(e)">{{ t('plan.week.startToday') }}</button>
          </article>
          <button v-if="!activeProgram && selected.isToday && !noPlan" type="button" class="pw-quiet" data-test="open-builder" @click="app.openPlanBuilder()">{{ t('coach.buildPlan') }}</button>
      </div>
  </div>
</template>

<style scoped>
.pw-line { margin-bottom: 1rem; font-size: 15px; line-height: 1.35; color: rgb(var(--c-fg-2)); }
.pw-bars { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
.pw-day { display: flex; min-width: 0; flex-direction: column; border-radius: var(--r-md); color: rgb(var(--c-muted)); -webkit-tap-highlight-color: transparent; }
.pw-day:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; }
.pw-track { display: flex; height: 8.75rem; width: 100%; flex-direction: column; align-items: center; justify-content: flex-end; }
/* Noch nichts in dieser Woche: keine leere Fläche über den flachen Balken */
.is-empty .pw-track { height: 1.5rem; }
.pw-extra { height: 16px; width: 16px; flex-shrink: 0; margin-bottom: 4px; color: rgb(var(--c-fg-2)); }
.pw-extra.is-plus { font-size: 16px; font-weight: 700; line-height: 1; text-align: center; }
/* Prozent der Spur abzüglich Platz für das Zeichen darüber, damit gleiche Werte immer gleich hoch sind */
.pw-bar { width: 100%; max-height: calc(100% - 20px); min-height: 6px; border-radius: 9px; background: rgb(var(--c-fg) / 0.13); transition: height 0.25s var(--ease-out); }
[data-tone='planned'] .pw-bar { background: rgb(var(--c-fg) / 0.42); }
[data-tone='missed'] .pw-bar { background: none; box-shadow: inset 0 0 0 1.5px rgb(var(--c-fg) / 0.42); }
[data-tone='done'] .pw-bar { background: rgb(var(--c-ring, var(--accent-ring))); }
.pw-day.is-today .pw-bar { background: rgb(var(--c-today)); }
.pw-name { display: block; padding: 8px 0 6px; font-size: 14px; line-height: 1.2; text-align: center; }
.pw-name::first-letter { text-transform: uppercase; }
.pw-day.is-today .pw-name { font-weight: 700; color: rgb(var(--c-fg)); }
.pw-day.is-selected .pw-name { font-weight: 700; color: rgb(var(--c-fg)); text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 5px; }

.pw-detail { margin-top: 1.25rem; }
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
@media (prefers-reduced-motion: reduce) { .pw-bar { transition: none; } }
</style>
