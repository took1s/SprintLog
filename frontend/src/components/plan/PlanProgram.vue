<script setup lang="ts">
// Das ganze aktive Programm: Name, Bearbeiten, Pause, Trainingstage der Woche, Fortschritt seit Start, alle Tage mit vollen Vorgaben.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { dayName, dayNotes, exerciseName, goalName, noteText, programName, untranslatedTexts } from '@/i18n/content';
import { useAiStore } from '@/stores/ai';
import { useAppStore } from '@/stores/app';
import WeekSchedule from '@/components/WeekSchedule.vue';
import { formatNumber, formatRelative } from '@/lib/format';
import { cycleWeek, prescriptionText } from '@/lib/program';

const app = useAppStore();
const ai = useAiStore();
const { activeProgram, clockDate, expandedDay, isDeloadNow, planWeek, programInfo, progressInPlan, templates } = storeToRefs(app);
const { currentPrescription, dayLabel, openProgramEditor, startProgramDay, stopProgram } = app;
/** Plan mit Texten, die es in der aktuellen Sprache noch nicht gibt (z. B. KI-Plan auf Russisch, App auf Deutsch). */
const needsTranslation = computed(() => !!activeProgram.value && ai.enabled && untranslatedTexts(activeProgram.value).length > 0);
/** Ziel-Einheiten pro Woche: aus der Vorlage, sonst Anzahl der Plan-Tage. */
const sessionsPerWeek = (key: string | null | undefined, days: number) => templates.value.find((x) => x.key === key)?.sessionsPerWeek ?? days;
// Der nächste Tag ist beim Öffnen schon aufgeklappt
expandedDay.value = programInfo.value?.next?.id ?? null;
</script>

<template>
  <div v-if="activeProgram && programInfo" data-test="plan-program" class="glass-panel rounded-3xl border border-accent/30 p-5">
      <div class="mb-4 flex items-start justify-between gap-3">
          <div class="min-w-0">
              <div class="text-tiny font-bold caps tracking-widest text-accent">{{ t('plan.activeProgram', { goal: goalName(activeProgram.goal) }) }}</div>
              <h2 class="hyphens-auto break-words text-2xl display leading-tight text-white">{{ programName(activeProgram) }}</h2>
              <div class="mt-1 font-mono text-tiny text-slate-400">
                  {{ t('plan.weekOf', { week: Math.min(programInfo.week, activeProgram.weeks), weeks: activeProgram.weeks }) }} · {{ tn('units.sessions', programInfo.sessions) }}
                  <template v-if="programInfo.lastDate"> · {{ t('plan.lastRelative', { when: formatRelative(programInfo.lastDate, clockDate) }) }}</template>
                  <template v-if="activeProgram.cycleWeeks"> · {{ t('plan.cycleWeek', { week: cycleWeek(activeProgram, planWeek), cycle: activeProgram.cycleWeeks }) }}</template>
              </div>
              <button v-if="needsTranslation" type="button" @click="ai.translateProgram(activeProgram.id)" :aria-busy="ai.translating === activeProgram.id" :title="t('plan.translateHint')"
                      class="plan-translate mt-2" data-test="plan-translate">
                  <svg class="h-3.5 w-3.5 flex-shrink-0" :class="{ 'animate-spin motion-reduce:animate-none': ai.translating === activeProgram.id }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>
                  {{ ai.translating === activeProgram.id ? t('plan.translating') : t('plan.translate') }}
              </button>
              <span v-if="isDeloadNow" class="mt-2 inline-block rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-micro font-black caps tracking-widest text-emerald-300" data-test="deload-badge">{{ t('plan.deloadWeek') }}</span>
          </div>
          <div class="flex flex-shrink-0 gap-2">
              <button @click="openProgramEditor(activeProgram)" class="cyber-outline-btn rounded-lg px-3 py-1.5 text-micro font-bold caps tracking-widest">{{ t('common.edit') }}</button>
              <button @click="stopProgram(activeProgram)" class="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-micro font-bold caps tracking-widest text-slate-400 hover:text-white">{{ t('plan.pause') }}</button>
          </div>
      </div>
      <div class="mb-5 h-1.5 overflow-hidden rounded-full bg-white/5">
          <div class="bar-accent h-full rounded-full" :style="{ width: Math.min(100, (programInfo.week - 1) / activeProgram.weeks * 100 + 4) + '%' }"></div>
      </div>
      <WeekSchedule :program="activeProgram" :sessions-per-week="sessionsPerWeek(activeProgram.templateKey, activeProgram.days.length)" />
      <p v-if="programInfo.finished" class="mb-4 rounded-xl border border-yellow-400/30 bg-yellow-400/10 p-3 text-xs text-yellow-300">
          {{ t('plan.completed') }}
      </p>

      <!-- Fortschritt seit Start -->
      <div v-if="progressInPlan.length" class="mb-4 rounded-2xl border border-white/5 bg-black/20 p-4" data-test="plan-progress">
          <div class="mb-2 flex items-baseline justify-between">
              <span class="text-tiny font-bold caps tracking-widest text-accent">{{ t('plan.progressTitle') }}</span>
              <span class="font-mono text-micro text-slate-500">{{ t('plan.progressInfo') }}</span>
          </div>
          <ul class="space-y-1">
              <li v-for="p in progressInPlan" :key="p.exerciseId" class="flex justify-between gap-3 text-xs">
                  <span class="truncate text-slate-200">{{ exerciseName(p.exerciseId, p.name) }}</span>
                  <span class="flex-shrink-0 font-mono text-tiny">
                      <span class="text-slate-400">{{ formatNumber(p.start, 1) }} → {{ formatNumber(p.current, 1) }} {{ t('units.kg') }}</span>
                      <span class="ml-2 font-bold" :class="p.change > 0 ? 'text-emerald-300' : p.change < 0 ? 'text-red-300' : 'text-slate-400'">{{ p.change > 0 ? '+' : '' }}{{ formatNumber(p.change, 1) }}%</span>
                  </span>
              </li>
          </ul>
      </div>

      <!-- Alle Tage -->
      <div class="space-y-2">
          <div v-for="day in activeProgram.days" :key="day.id" class="overflow-hidden rounded-xl border border-white/5 bg-black/20">
              <button :aria-expanded="expandedDay === day.id" :data-program-day="day.id" @click="expandedDay = expandedDay === day.id ? null : day.id" class="flex w-full items-center justify-between px-4 py-3 text-left">
                  <span class="text-sm font-bold text-white">{{ dayName(activeProgram, day) }} <span class="ml-2 font-mono text-tiny font-normal text-slate-500">{{ tn('units.exercises', day.exercises.length) }}</span></span>
                  <span class="flex-shrink-0 pl-3 text-right font-mono text-tiny text-slate-500"><span v-if="day.id === programInfo.next?.id" class="block font-bold text-accent" data-test="program-next">{{ app.nextPlanKicker }}</span>{{ dayLabel(day) }}</span>
              </button>
              <div v-if="expandedDay === day.id" class="border-t border-white/5 px-4 py-3">
                  <ul class="mb-3 space-y-1">
                      <li v-for="x in day.exercises" :key="x.id" class="text-xs">
                          <div class="flex justify-between gap-3">
                              <span class="truncate text-slate-300">{{ exerciseName(x.exerciseId, x.exerciseName) }}</span>
                              <span class="flex-shrink-0 font-mono text-tiny text-slate-500">{{ prescriptionText(currentPrescription(x)) }}</span>
                          </div>
                          <div v-if="currentPrescription(x).note" class="font-mono text-micro text-slate-600">{{ noteText(currentPrescription(x).note) }}</div>
                      </li>
                  </ul>
                  <p v-if="day.notes" class="mb-3 font-mono text-tiny text-slate-500">{{ dayNotes(activeProgram, day) }}</p>
                  <button @click="startProgramDay(day)" class="cyber-outline-btn w-full rounded-lg py-2 text-tiny font-bold caps tracking-widest">{{ t('plan.startThisDay') }}</button>
              </div>
          </div>
      </div>
  </div>
</template>
