<script setup lang="ts">
// Eigene und pausierte Pläne: einschalten oder bearbeiten.
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { goalName, programName } from '@/i18n/content';
import { useAppStore } from '@/stores/app';

const app = useAppStore();
const { otherPrograms } = storeToRefs(app);
const { activateProgram, openProgramEditor } = app;
</script>

<template>
  <div v-if="otherPrograms.length" data-test="plan-own">
      <h3 class="mb-3 display text-white">{{ t('plan.myPrograms') }}</h3>
      <div class="space-y-2">
          <div v-for="p in otherPrograms" :key="p.id" class="glass-panel flex items-center justify-between gap-3 rounded-2xl p-4">
              <div class="min-w-0">
                  <div class="truncate font-bold text-white">{{ programName(p) }}</div>
                  <div class="font-mono text-tiny text-slate-500">{{ goalName(p.goal) }} · {{ tn('units.days', p.days.length) }} · {{ tn('units.weeks', p.weeks) }}{{ p.templateKey ? '' : ` · ${t('plan.customTag')}` }}</div>
              </div>
              <div class="flex flex-shrink-0 gap-2">
                  <button @click="activateProgram(p)" class="cyber-outline-btn rounded-lg px-3 py-1.5 text-micro font-bold caps tracking-widest">{{ t('plan.activate') }}</button>
                  <button @click="openProgramEditor(p)" class="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-micro font-bold caps tracking-widest text-slate-400 hover:text-white">{{ t('common.edit') }}</button>
              </div>
          </div>
      </div>
  </div>
</template>
