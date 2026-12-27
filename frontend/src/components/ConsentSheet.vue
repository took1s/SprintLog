<script setup lang="ts">
// Zwei getrennte Fragen: Gesundheitsdaten speichern (bisherige Nutzer, einmal) und - freiwillig - Daten an den KI-Coach geben.
import { computed, nextTick, ref, watch } from 'vue';
import { t } from '@/i18n';
import { useAppStore } from '@/stores/app';
import { useConsentStore } from '@/stores/consent';
import AppIcon from '@/components/AppIcon.vue';

const app = useAppStore();
const consent = useConsentStore();
const AI_ITEMS = ['question', 'training', 'health'] as const;
const kind = computed(() => (consent.ai.open ? 'ai' : consent.askHealth ? 'health' : null));

const panel = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;
watch(kind, (k) => {
  if (k) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const target = k ? null : opener;
  void nextTick(() => (k ? panel.value : target?.isConnected ? target : null)?.focus({ preventScroll: true }));
}, { immediate: true });
</script>

<template>
  <transition name="sheet">
      <div v-if="kind" class="fixed inset-0 z-[90] flex items-end justify-center bg-ink/80 sm:items-center" @keydown.esc.stop="kind === 'ai' && consent.declineAi()">
          <div ref="panel" tabindex="-1" class="glass-panel modal-panel flex max-h-[92dvh] w-full max-w-md flex-col overflow-y-auto rounded-t-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] outline-none sm:rounded-3xl"
               role="dialog" aria-modal="true" aria-labelledby="consent-title" :data-test="`consent-${kind}`">
              <template v-if="kind === 'ai'">
                  <span class="mb-3 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/5 text-accent" aria-hidden="true"><AppIcon name="coach" class="h-6 w-6" /></span>
                  <h2 id="consent-title" class="display text-2xl leading-tight text-white">{{ t('consent.ai.title') }}</h2>
                  <p class="mt-3 text-sm leading-relaxed text-slate-300">{{ t('consent.ai.text') }}</p>
                  <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-white"><li v-for="i in AI_ITEMS" :key="i">{{ t(`consent.ai.items.${i}`) }}</li></ul>
                  <p class="mt-3 text-sm leading-relaxed text-slate-300">{{ t('consent.ai.not') }}</p>
                  <p class="mt-3 text-sm leading-relaxed text-slate-300">{{ t('consent.ai.optional') }}</p>
              </template>
              <template v-else>
                  <h2 id="consent-title" class="display text-2xl leading-tight text-white">{{ t('consent.health.title') }}</h2>
                  <p class="mt-3 text-sm leading-relaxed text-slate-300">{{ t('consent.health.text') }}</p>
                  <p class="mt-3 text-sm leading-relaxed text-slate-300">{{ t('consent.health.stored') }} {{ t('consent.age') }}</p>
              </template>
              <button type="button" class="-ml-1 mt-1 min-h-[2.75rem] self-start px-1 text-sm font-bold text-accent" @click="consent.doc = 'privacy'">{{ t('consent.links.privacy') }}</button>

              <p v-if="kind === 'ai' && consent.ai.failed" class="mt-1 text-sm font-bold text-red-300" role="alert">{{ t('consent.ai.failed') }}</p>
              <template v-if="kind === 'ai'">
                  <button type="button" class="btn-primary mt-3 min-h-[3.25rem] w-full rounded-xl text-base font-bold disabled:opacity-50" :disabled="consent.ai.busy" data-test="consent-ai-yes" @click="consent.grantAi()">{{ t('consent.ai.agree') }}</button>
                  <button type="button" class="mt-2 min-h-[3rem] w-full rounded-xl border border-white/10 text-sm font-bold text-white" data-test="consent-ai-no" @click="consent.declineAi()">{{ t('consent.ai.decline') }}</button>
              </template>
              <template v-else>
                  <button type="button" class="btn-primary mt-3 min-h-[3.25rem] w-full rounded-xl text-base font-bold" data-test="consent-health-yes" @click="consent.grantHealth()">{{ t('consent.health.agree') }}</button>
                  <button type="button" class="mt-2 min-h-[3rem] w-full rounded-xl border border-white/10 text-sm font-bold text-white" data-test="consent-health-other" @click="app.openSettings()">{{ t('consent.health.other') }}</button>
              </template>
          </div>
      </div>
  </transition>
</template>
