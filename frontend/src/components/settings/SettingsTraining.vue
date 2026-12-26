<script setup lang="ts">
// Einstellungen > Training: Pause, Signale und was beim Eintragen eines Satzes erscheint.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { isNative } from '@/lib/native';
import { useAppStore } from '@/stores/app';
import { useGuideStore } from '@/stores/guide';
import RestInput from './RestInput.vue';

const { settings } = storeToRefs(useAppStore());
const guide = useGuideStore();
/** Safari auf dem iPhone kennt keine Vibration - der Schalter bleibt, aber mit Erklärung. */
const canVibrate = isNative() || 'vibrate' in navigator;

// Unterpunkte erscheinen nur, wenn sie etwas bewirken; ihr Wert bleibt gespeichert
const timer = computed(() => (['autoTimer', 'sound', 'duckMusic', 'countdown', 'vibration'] as const).filter((k) => settings.value.sound || (k !== 'duckMusic' && k !== 'countdown')));
const during = computed(() => (['wakeLock', 'rpePrompt', 'expertTerms', 'useRir', 'showTechnique'] as const).filter((k) => k !== 'useRir' || settings.value.expertTerms));
const isSub = (k: string) => k === 'duckMusic' || k === 'countdown' || k === 'useRir';
</script>

<template>
  <section class="set-group">
    <h3 class="set-title">{{ t('settings.rest.title') }}</h3>
    <div class="set-rows">
      <RestInput v-model="settings.restGym" :label="t('settings.rest.gym')" data-test="rest-gym" />
      <RestInput v-model="settings.restField" :label="t('settings.rest.field')" data-test="rest-field" />
      <label v-for="key in timer" :key="key" class="set-row" :class="{ 'is-sub': isSub(key) }" :data-setting="key">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t(`settings.toggles.${key}`) }}</span><span v-if="key === 'vibration' && !canVibrate" class="set-hint">{{ t('settings.noVibration') }}</span></span>
        <input v-model="settings[key]" type="checkbox" class="set-switch">
      </label>
    </div>
  </section>

  <section class="set-group">
    <h3 class="set-title">{{ t('settings.during') }}</h3>
    <div class="set-rows">
      <label v-for="key in during" :key="key" class="set-row" :class="{ 'is-sub': isSub(key) }" :data-setting="key">
        <span class="set-label flex-1">{{ t(`settings.toggles.${key}`) }}</span>
        <input v-model="settings[key]" type="checkbox" class="set-switch">
      </label>
      <label class="set-row">
        <span class="set-label flex-1">{{ t('settings.guide') }}</span>
        <input type="checkbox" class="set-switch" :checked="guide.on" data-test="settings-guide" @change="guide.setOn(($event.target as HTMLInputElement).checked)">
      </label>
    </div>
  </section>
</template>
