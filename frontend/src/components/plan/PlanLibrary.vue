<script setup lang="ts">
// Plan finden: Plan für mich, eigener Plan, fertige Vorlagen.
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { goalName, levelName, templateDay, templateText } from '@/i18n/content';
import { useAppStore } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';

const app = useAppStore();
const { activeProgram, filteredTemplates, templateFilter, templates } = storeToRefs(app);
const { football } = storeToRefs(useOnboardingStore());
const { openPlanBuilder, openProgramEditor, startTemplate } = app;
const FILTERS = ['all', 'Football', 'Gym'] as const;
</script>

<template>
  <div data-test="plan-library">
      <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h3 class="display text-white">{{ activeProgram ? t('plan.otherPrograms') : t('plan.startProgram') }}</h3>
          <div class="flex gap-2">
              <button type="button" @click="openPlanBuilder()" class="cyber-btn flex min-h-[2.75rem] items-center rounded-lg px-3 text-tiny font-bold caps tracking-widest" data-test="open-builder">{{ t('coach.buildPlan') }}</button>
              <button @click="openProgramEditor()" class="cyber-outline-btn flex min-h-[2.75rem] items-center rounded-lg px-3 text-tiny font-bold caps tracking-widest">{{ t('plan.newCustom') }}</button>
          </div>
      </div>
      <div v-if="football" class="mb-3 flex gap-2" role="radiogroup">
          <button v-for="f in FILTERS" :key="f" type="button" role="radio" :aria-checked="templateFilter === f" @click="templateFilter = f"
                  class="chip" :class="templateFilter === f ? 'chip-active' : 'chip-idle'">{{ t(`plan.filter.${f}`) }}</button>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
          <div v-for="tpl in filteredTemplates" :key="tpl.key" class="glass-panel flex min-w-0 flex-col rounded-2xl p-4" :data-template="tpl.key">
              <div class="mb-1 flex flex-wrap items-center gap-1.5">
                  <span class="rounded-md border border-accent/20 bg-accent/10 px-2 py-0.5 text-micro font-bold caps tracking-widest text-accent">{{ goalName(tpl.goal) }}</span>
                  <span class="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-micro font-bold caps tracking-widest text-slate-400">{{ levelName(tpl.level) }}</span>
                  <span class="font-mono text-micro text-slate-500">{{ t('plan.perWeek', { n: tpl.daysPerWeek ?? tpl.days.length }) }} · {{ tn('units.weeks', tpl.weeks) }}</span>
              </div>
              <h4 class="font-bold text-white">{{ templateText(tpl.key, 'name', tpl.name) }}</h4>
              <p class="mb-2 mt-1 flex-1 text-xs text-slate-400">{{ templateText(tpl.key, 'description', tpl.description) }}</p>
              <p class="mb-2 font-mono text-tiny text-slate-500">{{ tpl.days.map((d, i) => templateDay(tpl.key, i, 'name', d.name)).join(' · ') }}</p>
              <div v-if="tpl.sources?.length" class="mb-3 space-y-0.5">
                  <a v-for="src in tpl.sources" :key="src.url" :href="src.url" target="_blank" rel="noopener noreferrer"
                     class="block truncate font-mono text-micro text-accent/70 underline decoration-dotted hover:text-accent">{{ t('plan.sources') }}: {{ src.title }}</a>
              </div>
              <button @click="startTemplate(tpl)" :disabled="activeProgram?.templateKey === tpl.key" class="btn-secondary min-h-[2.75rem] rounded-xl py-2 text-xs font-bold disabled:opacity-50">{{ activeProgram?.templateKey === tpl.key ? t('plan.active') : t('common.start') }}</button>
          </div>
      </div>
      <p v-if="!templates.length" class="glass-panel rounded-2xl p-6 text-center font-mono text-xs text-slate-500">{{ t('plan.templatesOffline') }}</p>
  </div>
</template>
