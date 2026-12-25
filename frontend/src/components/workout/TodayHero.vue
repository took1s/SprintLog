<script setup lang="ts">
// «Главная», oberer Teil: EINE Überschrift (Einheit des Tages, sonst das Urteil des Trainers) direkt auf dem Hintergrund,
// darunter die eine Hauptaktion. Das Datum steht im Kopf (AppHeader), Gründe und Motivation in CoachNote.
// Der Himmel ist eine austauschbare Schicht dahinter (slot "backdrop"), der Rest des Bildschirms kommt in den Standard-Slot.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { dayName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { usePlannedStore } from '@/stores/planned';
import { appearance, isSky } from '@/lib/theme';
import { mdInfo } from '@/lib/matchDay';
import { weekdayHints } from '@/lib/program';
import { localDay } from '@/lib/wellness';

const app = useAppStore();
const { activeProgram, clockDate, coach, newcomer, nextPlanKicker, programInfo, session, sessionActive } = storeToRefs(app);
const { openPlanBuilder, openTraining, startProgramDay, startWorkout } = app;

const today = computed(() => localDay(clockDate.value));
const md = computed(() => mdInfo(today.value, activeProgram.value));
/** Allererster Start: eine klare Aufforderung statt Tagesurteil. */
const first = computed(() => newcomer.value && coach.value.kind === 'train');

const planned = usePlannedStore();
/** Heute ersetzt eine Einheit (meist vom Coach) den Plan-Tag: sie ist der Haupt-Knopf, der Plan-Tag rückt weiter. */
const replacement = computed(() => (planned.replacementToday?.status === 'planned' ? planned.replacementToday : null));
const replacedDay = computed(() => (replacement.value && activeProgram.value ? programInfo.value?.todayDay ?? null : null));
const next = computed(() => (!replacement.value && activeProgram.value && programInfo.value?.next ? programInfo.value.next : null));
const mdAdjust = computed(() => (md.value && md.value.label !== 'MD' && md.value.volume < 1 ? Math.round((1 - md.value.volume) * 100) : 0));
/**
 * Der Plan-Tag ist nur dann Überschrift und Haupt-Knopf, wenn er heute dran ist und der Coach heute Training sieht.
 * Ruhetag, Spieltag oder Mannschaftstraining: er steht ruhig als "Als Nächstes" da - sonst schreit der Bildschirm
 * "Trainieren!", während der Trainer "Ruhetag" sagt.
 */
const nextIsToday = computed(() => {
  const info = programInfo.value;
  return !!next.value && (info?.nextBy !== 'weekday' || !info?.nextDate || localDay(info.nextDate) <= today.value);
});
/**
 * Der Coach sagt "Ruhetag", obwohl der Wochenplan heute Training vorsieht (Belastungssprung, heute schon trainiert):
 * Die Plan-Zeile erklärt das, statt mit "Heute laut Plan" zu widersprechen. Nur Text - am Plan ändert sich nichts.
 */
const restInstead = computed(() => coach.value.kind === 'rest' && nextIsToday.value && programInfo.value?.nextBy === 'weekday');
const nextPrimary = computed(() => nextIsToday.value && ['train', 'light', 'rehab'].includes(coach.value.kind));
const showFocus = computed(() => !!md.value && md.value.label !== 'MD' && ['train', 'light'].includes(coach.value.kind));

/** "Push (Fr, MD-2)" -> "Push": Wochentag und Spielphase stehen schon daneben. */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, (part) => (weekdayHints(part).length ? '' : part)) || name;

type Mode = 'running' | 'replacement' | 'plan' | 'verdict';
const mode = computed<Mode>(() => (sessionActive.value ? 'running' : replacement.value ? 'replacement' : nextPrimary.value ? 'plan' : 'verdict'));
const heading = computed(() => {
  if (mode.value === 'running') return t('start.running');
  if (mode.value === 'replacement') return replacement.value!.title;
  if (mode.value === 'plan') return plainName(dayName(activeProgram.value, next.value!));
  return first.value ? t('start.first.title') : t(`coach.kinds.${coach.value.kind}.title`);
});
const details = computed(() => {
  if (mode.value === 'running') return session.value.sets.length ? tn('units.sets', session.value.sets.length) : '';
  if (mode.value === 'replacement') {
    const r = replacement.value!;
    const kicker = r.source === 'coach' ? `${t('planned.replaceKicker')}, ${t('planned.byCoach')}` : t('planned.replaceKicker');
    return [kicker, tn('units.exercises', r.exercises.length), replacedDay.value ? t('planned.insteadOf', { day: plainName(dayName(activeProgram.value, replacedDay.value)) }) : ''].filter(Boolean).join(' · ');
  }
  if (mode.value === 'plan') {
    return [
      tn('units.exercises', next.value!.exercises.length),
      mdAdjust.value ? t('md.lighter', { label: md.value!.label, pct: mdAdjust.value }) : '',
      coach.value.kind === 'light' ? t('coach.kinds.light.title') : '',
    ].filter(Boolean).join(' · ');
  }
  return first.value ? t('start.first.text') : coach.value.noPlan ? t('coach.noPlanToday') : t(`coach.kinds.${coach.value.kind}.text`);
});
/** Längstes Wort zählt: "Oberkörperkraft" braucht auf 320 px eine kleinere Schrift als "Тяга, руки и кор". */
const longest = computed(() => Math.max(...heading.value.split(/[\s-]+/).map((w) => w.length)));
const long = computed(() => heading.value.length > 30 || longest.value > 13);
/** Boden unter dem Himmel ist immer dunkel - auch wenn die App am Tag hell ist. */
const ground = computed(() => (isSky(appearance.value.theme) ? { 'data-theme': appearance.value.theme, 'data-scheme': 'dark' } : {}));
</script>

<template>
  <section class="today-hero" :data-coach="coach.kind" data-test="coach-card" aria-labelledby="today-title">
      <div class="home-sky">
          <slot name="backdrop" />
          <div class="home-sky-text">
              <h1 id="today-title" class="today-title display" :class="{ 'is-long': long, 'is-giant': longest > 18 }" data-test="today-title">{{ heading }}</h1>
              <p v-if="details" class="today-text" :data-test="mode === 'verdict' ? 'coach-text' : 'today-details'">{{ details }}</p>
              <p v-if="md && md.label !== 'MD'" class="today-md" :title="t(`md.focus.${md.focus}`)" data-test="today-md">{{ md.label }}<template v-if="showFocus"> · {{ t(`md.focus.${md.focus}`) }}</template></p>
          </div>
      </div>

      <div class="home-ground" v-bind="ground">
          <!-- Hauptaktion: laufende Einheit > Ersatz-Einheit > Plan-Tag (wenn heute dran) > leere Einheit -->
          <button v-if="mode === 'running'" type="button" class="today-cta" data-test="resume-workout" @click="openTraining()">{{ t('start.resume') }}</button>
          <template v-else-if="mode === 'replacement'">
              <button type="button" class="today-cta" :aria-label="`${t('start.begin')}: ${heading}`" data-test="start-replacement" @click="planned.start(replacement!.clientId)">{{ t('start.begin') }}</button>
              <button type="button" class="home-link" data-test="replacement-undo" @click="planned.restorePlanDay(replacement!.clientId)">↺ {{ t('planned.backToPlan') }}</button>
          </template>
          <button v-else-if="mode === 'plan'" type="button" class="today-cta" :aria-label="`${t('start.begin')}: ${heading}`" data-test="start-plan" @click="startProgramDay(next!)">{{ t('start.begin') }}</button>
          <button v-else-if="next" type="button" class="today-next" data-test="start-plan" @click="startProgramDay(next)">
              <span class="min-w-0 flex-1 text-left">
                  <span class="today-next-kicker" data-test="plan-kicker">{{ restInstead ? t('start.planRest') : nextPlanKicker }}</span>
                  <span class="today-next-title">{{ plainName(dayName(activeProgram, next)) }}</span>
                  <span class="today-next-kicker">{{ tn('units.exercises', next.exercises.length) }}</span>
                  <span v-if="restInstead" class="mt-1 block text-[13px] leading-snug text-slate-300" data-test="plan-rest-hint">{{ t('start.planRestHint') }}</span>
              </span>
              <svg class="h-5 w-5 flex-shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>
          </button>
          <button v-else type="button" class="today-cta" data-test="start-empty" @click="startWorkout">{{ first ? t('start.first.cta') : t('start.empty') }}</button>

          <button v-if="first && !sessionActive" type="button" class="home-link is-center" data-test="coach-build" @click="openPlanBuilder()">{{ t('start.first.plan') }}</button>
          <button v-else-if="!activeProgram && !sessionActive" type="button" class="home-link" data-test="coach-build" @click="openPlanBuilder()">
              <span><b class="text-white">{{ t('coach.buildPlan') }}</b>: {{ t('coach.noPlanShort') }}</span>
          </button>
          <slot :verdict="mode !== 'verdict'" />
      </div>
  </section>
</template>
