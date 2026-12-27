<script setup lang="ts">
// Start-Fragen direkt nach der Registrierung: eine Frage pro Bild, große Antworten unten beim Daumen, Antippen geht weiter.
// Am Ende steht ein passender Plan - oder "ohne Plan". Überspringen geht jederzeit, nichts davon ist Pflicht.
import { computed, nextTick, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t, tn } from '@/i18n';
import { levelName, templateText } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';
import { SPORTS, focusesFor, type Sport } from '@/lib/onboarding';
import { WEEKDAYS } from '@/lib/schedule';
import { tap } from '@/lib/native';
import type { PlanFocus, PlanLevel } from '@/lib/planBuilder';
import type { ProgramTemplate } from '@/types';
import { appearance, isSky } from '@/lib/theme';
import AppIcon from '@/components/AppIcon.vue';
import CoachPicture from '@/components/decor/CoachPicture.vue';

const app = useAppStore();
const onboarding = useOnboardingStore();
const { online, planBuilder, planChoices, recoveryCodes } = storeToRefs(app);
const { sport, step, steps } = storeToRefs(onboarding);

/** Erst die Wiederherstellungscodes sichern, dann fragen. */
const visible = computed(() => onboarding.open && !recoveryCodes.value);
const a = computed(() => planBuilder.value.answers);
const index = computed(() => steps.value.indexOf(step.value));

const LEVELS: PlanLevel[] = ['Beginner', 'Intermediate', 'Advanced'];
const DAYS = [2, 3, 4, 5] as const;
const SPORT_ICONS = { football: 'field', gym: 'gym', home: 'home' } as const;
// 1.1.2024 war ein Montag
const dayName = (d: number, weekday: 'long' | 'short' = 'long') => new Date(2024, 0, 1 + d).toLocaleDateString(intlLocale(), { weekday }).replace('.', '');
const picture = computed(() => isSky(appearance.value.theme));

function answer(change: () => void) { tap(); change(); onboarding.go(1); }
const pickSport = (s: Sport) => answer(() => { onboarding.setSport(s); });
const pickFocus = (f: PlanFocus) => answer(() => { a.value.focus = f; });
const pickDays = (n: number) => answer(() => { a.value.daysPerWeek = n; });
const pickMatch = (d: number | null) => answer(() => { a.value.matchDay = d; });
const pickLevel = (l: PlanLevel) => answer(() => { a.value.level = l; });

async function start(template: ProgramTemplate) {
  await app.startPlanChoice(template);
  if (app.activeProgram?.templateKey === template.key) onboarding.finish();
}

const best = computed(() => planChoices.value[0]?.template ?? null);
const others = computed(() => planChoices.value.slice(1).map((c) => c.template));

// Fokus auf die neue Frage: Screenreader liest sie vor
const title = ref<HTMLElement | null>(null);
watch([step, visible], () => { if (visible.value) void nextTick(() => title.value?.focus({ preventScroll: true })); }, { immediate: true });
</script>

<template>
  <transition name="sheet">
      <div v-if="visible" class="onboarding fixed inset-0 z-[80] flex justify-center bg-ink" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" :class="{ 'has-pic': picture }" data-test="onboarding" :data-step="step">
          <div class="flex h-full w-full max-w-md flex-col px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[calc(max(1rem,env(safe-area-inset-top))+var(--edge))]">
              <div class="relative z-[2] flex min-h-[2.75rem] items-center justify-between gap-3">
                  <button v-if="index > 0" type="button" class="-ml-2 min-h-[2.75rem] px-2 text-sm font-bold text-white" data-test="onboarding-back" @click="onboarding.go(-1)">‹ {{ t('onboarding.back') }}</button>
                  <span v-else></span>
                  <button v-if="step !== 'plan'" type="button" class="-mr-2 min-h-[2.75rem] px-2 text-sm font-bold text-white" data-test="onboarding-skip" @click="onboarding.finish()">{{ t('onboarding.skip') }}</button>
              </div>
              <div class="relative z-[2] mt-2 flex gap-1.5" role="progressbar" :aria-valuemin="1" :aria-valuemax="steps.length" :aria-valuenow="index + 1" :aria-label="t('onboarding.progress', { n: index + 1, total: steps.length })">
                  <span v-for="(s, i) in steps" :key="s" class="h-1 flex-1 rounded-full" :class="i <= index ? 'bg-accent' : 'bg-white/20'"></span>
              </div>

              <CoachPicture v-if="picture" />
              <div class="relative flex items-start gap-3" :class="picture ? 'mt-4' : 'mt-8'">
                  <span v-if="!picture" class="mt-0.5 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/5 text-accent" aria-hidden="true"><AppIcon name="coach" class="h-6 w-6" /></span>
                  <div class="min-w-0">
                      <h2 id="onboarding-title" ref="title" tabindex="-1" class="display text-2xl leading-tight text-white outline-none">{{ t(`onboarding.${step}.title`) }}</h2>
                      <p class="mt-1 text-sm leading-relaxed text-slate-400">{{ step === 'days' && !onboarding.football ? t('onboarding.days.textSolo') : t(`onboarding.${step}.text`) }}</p>
                  </div>
              </div>

              <div class="relative -mx-1 flex min-h-0 flex-col overflow-y-auto px-1" :class="picture ? 'mt-3 flex-shrink' : 'mt-6 flex-1'">
                  <div class="mt-auto space-y-2 pb-1">
                      <template v-if="step === 'sport'">
                          <button v-for="s in SPORTS" :key="s" type="button" class="onboarding-option" :class="{ 'is-on': sport === s }" :aria-pressed="sport === s" :data-sport="s" @click="pickSport(s)">
                              <AppIcon :name="SPORT_ICONS[s]" class="h-6 w-6 flex-shrink-0 text-accent" />
                              <span class="min-w-0"><span class="block font-bold text-white">{{ t(`onboarding.sports.${s}.name`) }}</span><span class="block text-xs text-slate-400">{{ t(`onboarding.sports.${s}.hint`) }}</span></span>
                          </button>
                      </template>
                      <template v-else-if="step === 'focus'">
                          <button v-for="f in focusesFor(sport)" :key="f" type="button" class="onboarding-option font-bold text-white" :class="{ 'is-on': a.focus === f }" :aria-pressed="a.focus === f" :data-focus="f" @click="pickFocus(f)">{{ t(`builder.focuses.${f}`) }}</button>
                      </template>
                      <template v-else-if="step === 'days'">
                          <button v-for="n in DAYS" :key="n" type="button" class="onboarding-option font-bold text-white" :class="{ 'is-on': a.daysPerWeek === n }" :aria-pressed="a.daysPerWeek === n" :data-days="n" @click="pickDays(n)">{{ tn('onboarding.daysOption', n) }}</button>
                      </template>
                      <template v-else-if="step === 'match'">
                          <button type="button" class="onboarding-option font-bold text-white" :class="{ 'is-on': a.matchDay === null }" :aria-pressed="a.matchDay === null" data-match="none" @click="pickMatch(null)">{{ t('onboarding.noMatch') }}</button>
                          <div class="grid grid-cols-4 gap-2">
                              <button v-for="d in WEEKDAYS" :key="d" type="button" class="onboarding-option is-day font-bold capitalize text-white" :aria-label="dayName(d)" :class="{ 'is-on': a.matchDay === d }" :aria-pressed="a.matchDay === d" :data-match="d" @click="pickMatch(d)">{{ dayName(d, 'short') }}</button>
                          </div>
                      </template>
                      <template v-else-if="step === 'level'">
                          <button v-for="l in LEVELS" :key="l" type="button" class="onboarding-option" :class="{ 'is-on': a.level === l }" :aria-pressed="a.level === l" :data-level="l" @click="pickLevel(l)">
                              <span class="min-w-0"><span class="block font-bold text-white">{{ levelName(l) }}</span><span class="block text-xs text-slate-400">{{ t(`onboarding.levels.${l}`) }}</span></span>
                          </button>
                      </template>
                      <template v-else>
                          <p v-if="!best || !online" class="rounded-2xl bg-white/5 p-4 text-sm leading-relaxed text-slate-300" data-test="onboarding-noplan">{{ online ? t('onboarding.plan.none') : t('onboarding.plan.offline') }}</p>
                          <template v-else>
                              <div class="rounded-2xl border border-accent/50 bg-accent/5 p-4" :data-choice="best.key">
                                  <p class="break-words text-lg font-bold leading-tight text-white">{{ templateText(best.key, 'name', best.name) }}</p>
                                  <p class="mt-1 text-xs text-slate-400">{{ t('builder.perWeek', { n: best.sessionsPerWeek ?? best.days.length }) }} · {{ tn('units.weeks', best.weeks) }} · {{ levelName(best.level) }}</p>
                                  <p class="mt-2 text-sm leading-relaxed text-slate-300">{{ templateText(best.key, 'description', best.description) }}</p>
                                  <p v-if="sport === 'home'" class="mt-2 text-xs leading-relaxed text-slate-400">{{ t('onboarding.plan.home') }}</p>
                                  <button type="button" class="btn-primary mt-4 min-h-[3.25rem] w-full rounded-xl text-base font-bold disabled:opacity-50" :disabled="planBuilder.busy" :data-start-choice="best.key" @click="start(best)">{{ t('onboarding.plan.start') }}</button>
                              </div>
                              <button v-for="o in others" :key="o.key" type="button" class="onboarding-option" :disabled="planBuilder.busy" :data-start-choice="o.key" @click="start(o)">
                                  <span class="min-w-0 flex-1"><span class="block break-words font-bold leading-tight text-white">{{ templateText(o.key, 'name', o.name) }}</span><span class="block text-xs text-slate-400">{{ t('builder.perWeek', { n: o.sessionsPerWeek ?? o.days.length }) }} · {{ levelName(o.level) }}</span></span>
                                  <span class="flex-shrink-0 text-xs font-bold text-accent">{{ t('builder.start') }}</span>
                              </button>
                          </template>
                          <button type="button" class="min-h-[3rem] w-full text-sm font-bold text-slate-300" data-test="onboarding-noplan-go" @click="onboarding.finish()">{{ t('onboarding.plan.without') }}</button>
                      </template>
                  </div>
              </div>
          </div>
      </div>
  </transition>
</template>
