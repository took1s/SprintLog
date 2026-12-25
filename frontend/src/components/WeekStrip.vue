<script setup lang="ts">
// Diese Woche auf einen Blick (Mo-So): Wochentag und Datum. Gefüllt = trainiert, Rand = geplant, Ball = Spiel, farbig = heute.
// Mannschaftstraining, Zusatz-Einheiten und Routinen zeigt ein Tipp in der Zeile darunter.
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import AppIcon from '@/components/AppIcon.vue';
import { useAppStore } from '@/stores/app';
import { useRoutinesStore } from '@/stores/routines';
import { usePlannedStore } from '@/stores/planned';
import { indexByDay } from '@/lib/calendar';
import { addDays, parseDay, routinesOnDay } from '@/lib/routines';
import { isTeamDay, kindOf, weekdayOf } from '@/lib/schedule';
import { mdLabel } from '@/lib/matchDay';
import { mdWhen } from '@/lib/matchDayText';

const app = useAppStore();
const routines = useRoutinesStore();
const planned = usePlannedStore();
const { allWorkouts, activeProgram } = storeToRefs(app);
const { today } = storeToRefs(routines);

const index = computed(() => indexByDay(allWorkouts.value));
const monday = computed(() => addDays(today.value, -weekdayOf(parseDay(today.value))));

const days = computed(() => Array.from({ length: 7 }, (_, i) => {
  const day = addDays(monday.value, i);
  const d = index.value.get(day);
  const r = routinesOnDay(routines.routines, day);
  const extra = planned.items.find((p) => p.date === day && p.pending !== 'delete' && p.status !== 'skipped') ?? null;
  return {
    day,
    date: parseDay(day),
    kind: kindOf(activeProgram.value, i),
    sessions: d?.sessions ?? 0,
    match: !!d?.kinds.includes('Match'),
    team: isTeamDay(activeProgram.value, i) || !!d?.kinds.includes('Team'),
    extra,
    routinesDue: r.due.length,
    routinesDone: r.done,
    md: mdLabel(day, activeProgram.value),
    past: day < today.value,
    isToday: day === today.value,
  };
}));

const selected = ref<string | null>(null);
/** Zeile unter der Leiste nur für einen anderen Tag - heute erklärt die Tageskarte darunter schon alles. */
const shown = computed(() => (selected.value && selected.value !== today.value ? days.value.find((d) => d.day === selected.value) ?? null : null));
function pick(day: string) { selected.value = selected.value === day ? null : day; }
const isMatch = (d: (typeof days.value)[number]) => d.match || d.kind === 'match';
/** Kreis um das Datum: was war oder kommt. Heute hat immer die eigene Farbe. */
const mark = (d: (typeof days.value)[number]) => (d.isToday ? 'is-now' : d.sessions ? 'is-done' : !d.past && (isMatch(d) || d.kind === 'training' || d.extra || d.team) ? 'is-training' : '');
const name = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'short' }).replace('.', '').slice(0, 2);
const longName = (d: Date) => d.toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long' });

function describe(d: (typeof days.value)[number]): string {
  const parts: string[] = [d.kind === 'match' ? t('week.match') : d.kind === 'training' ? t('week.training') : t('week.rest')];
  if (d.team) parts.push(t('week.team'));
  if (mdWhen(d.md)) parts.push(mdWhen(d.md));
  if (d.sessions) parts.push(tn('week.done', d.sessions));
  if (d.extra) parts.push(t('week.extra', { title: d.extra.title }));
  if (d.routinesDue) parts.push(t('week.routines', { done: d.routinesDone, total: d.routinesDue }));
  return parts.join(' · ');
}
</script>

<template>
  <div class="mt-4" data-test="week-strip">
      <div class="week-strip" role="group" :aria-label="t('week.aria')">
          <button v-for="d in days" :key="d.day" type="button" class="week-day" :class="{ 'is-today': d.isToday, 'is-past': d.past, 'is-selected': (selected ?? today) === d.day }"
                  :aria-pressed="(selected ?? today) === d.day" :aria-label="`${longName(d.date)}: ${describe(d)}`" :data-day="d.day" @click="pick(d.day)">
              <span class="week-day-name" aria-hidden="true">{{ name(d.date) }}</span>
              <span class="week-date" :class="mark(d)" aria-hidden="true"><AppIcon v-if="isMatch(d)" name="match" class="h-5 w-5" /><template v-else>{{ d.date.getDate() }}</template></span>
          </button>
      </div>
      <transition name="swap" mode="out-in">
          <p v-if="shown" :key="shown.day" class="mt-2 text-[13px] leading-snug text-slate-400" aria-live="polite" data-test="week-detail">
              <span class="font-semibold text-slate-200">{{ longName(shown.date) }}</span> · {{ describe(shown) }}
          </p>
      </transition>
  </div>
</template>
