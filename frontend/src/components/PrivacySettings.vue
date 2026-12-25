<script setup lang="ts">
// Einstellungen: Einwilligungen ansehen und widerrufen, Rechtstexte öffnen.
import { t } from '@/i18n';
import { formatDate } from '@/lib/format';
import { useAiStore } from '@/stores/ai';
import { useConsentStore } from '@/stores/consent';

const ai = useAiStore();
const consent = useConsentStore();
async function toggleAi(e: Event) {
  const box = e.target as HTMLInputElement;
  if (box.checked) await consent.ensureAi(); else await consent.withdrawAi();
  box.checked = consent.aiGranted; // abgelehnt: Haken zurücknehmen
}
</script>

<template>
  <section class="mb-6" data-test="settings-privacy">
      <h4 class="label-xs mb-3 text-accent">{{ t('consent.title') }}</h4>
      <label v-if="ai.enabled" class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/20 p-3">
          <span class="min-w-0">
              <span class="block text-sm text-slate-200">{{ t('consent.ai.toggle') }}</span>
              <span class="block text-xs leading-snug text-slate-400">{{ t('consent.ai.toggleHint') }}</span>
          </span>
          <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="consent.aiGranted" data-test="consent-ai-toggle" @change="toggleAi">
      </label>
      <p class="mt-2 px-1 text-xs leading-relaxed text-slate-400" data-test="consent-health-state">
          {{ consent.state.health ? `${t('consent.health.since', { date: formatDate(consent.state.health.grantedAt) })} ${t('consent.health.stop')}` : t('consent.health.open') }}
      </p>
      <div class="mt-1 flex flex-wrap gap-x-4">
          <button v-for="d in (['privacy', 'imprint'] as const)" :key="d" type="button" class="min-h-[2.75rem] px-1 text-sm font-bold text-accent" :data-legal="d" @click="consent.doc = d">{{ t(`consent.links.${d}`) }}</button>
      </div>
  </section>
</template>
