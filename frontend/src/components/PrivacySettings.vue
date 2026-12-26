<script setup lang="ts">
// Einstellungen: Einwilligungen ansehen und widerrufen, Rechtstexte öffnen.
import { t } from '@/i18n';
import { formatDate } from '@/lib/format';
import { useAiStore } from '@/stores/ai';
import { useConsentStore } from '@/stores/consent';
import AppIcon from '@/components/AppIcon.vue';

const ai = useAiStore();
const consent = useConsentStore();
async function toggleAi(e: Event) {
  const box = e.target as HTMLInputElement;
  if (box.checked) await consent.ensureAi(); else await consent.withdrawAi();
  box.checked = consent.aiGranted; // abgelehnt: Haken zurücknehmen
}
</script>

<template>
  <section class="set-group" data-test="settings-privacy">
    <h3 class="set-title">{{ t('consent.title') }}</h3>
    <div class="set-rows">
      <label v-if="ai.enabled" class="set-row cursor-pointer">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t('consent.ai.toggle') }}</span><span class="set-hint">{{ t('consent.ai.toggleHint') }}</span></span>
        <input type="checkbox" class="set-switch" :checked="consent.aiGranted" data-test="consent-ai-toggle" @change="toggleAi">
      </label>
      <button v-for="d in (['privacy', 'imprint'] as const)" :key="d" type="button" class="set-row" :data-legal="d" @click="consent.doc = d">
        <span class="set-label flex-1">{{ t(`consent.links.${d}`) }}</span>
        <AppIcon name="forward" class="set-chevron" />
      </button>
    </div>
    <p class="set-note" data-test="consent-health-state">
      {{ consent.state.health ? `${t('consent.health.since', { date: formatDate(consent.state.health.grantedAt) })} ${t('consent.health.stop')}` : t('consent.health.open') }}
    </p>
  </section>
</template>
