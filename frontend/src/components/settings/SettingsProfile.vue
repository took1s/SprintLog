<script setup lang="ts">
// Einstellungen > Profil: was man trainiert, Sportler-Profil für den Coach, Sprache.
import { computed } from 'vue';
import { LOCALE_NAMES, locale, setLocale, SUPPORTED_LOCALES, t } from '@/i18n';
import { SPORTS } from '@/lib/onboarding';
import { useAiStore, type POSITIONS } from '@/stores/ai';
import { useAppStore } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';
import AppIcon from '@/components/AppIcon.vue';

type Position = (typeof POSITIONS)[number];
const app = useAppStore();
const ai = useAiStore();
const onboarding = useOnboardingStore();
const shownSport = computed(() => onboarding.sport ?? 'football');
/** Der Plan enthält noch Spiel- oder Team-Tage: nichts still ändern, nur darauf hinweisen. */
const leftoverDays = computed(() => !!((app.activeProgram?.matchDays ?? 0) | (app.activeProgram?.teamDays ?? 0)));
const profileText = computed(() => {
  if (!ai.profileFilled) return t('ai.profile.hint');
  return [ai.profile.position ? t(`ai.profile.positions.${ai.profile.position as Position}`) : null, ai.profile.level].filter(Boolean).join(' · ') || t('ai.profile.intro');
});
</script>

<template>
  <section class="set-group">
    <h3 class="set-title">{{ t('settings.sport.title') }}</h3>
    <div class="set-seg" role="radiogroup" :aria-label="t('settings.sport.title')" data-test="settings-sport">
      <button v-for="s in SPORTS" :key="s" type="button" role="radio" :aria-checked="shownSport === s" :data-sport-option="s" @click="onboarding.setSport(s)">{{ t(`onboarding.sports.${s}.name`) }}</button>
    </div>
    <p class="set-note" data-test="settings-sport-hint">{{ onboarding.football ? t('settings.sport.football') : leftoverDays ? t('settings.sport.leftover') : t('settings.sport.solo') }}</p>
  </section>

  <section class="set-group">
    <h3 class="set-title">{{ t('common.language') }}</h3>
    <div class="set-seg" role="radiogroup" :aria-label="t('common.language')">
      <button v-for="code in SUPPORTED_LOCALES" :key="code" type="button" role="radio" :aria-checked="locale === code" :lang="code" @click="setLocale(code)">{{ LOCALE_NAMES[code] }}</button>
    </div>
  </section>

  <div v-if="ai.enabled" class="set-group set-rows">
    <button type="button" class="set-row" data-test="settings-profile" @click="ai.openProfile()">
      <span class="min-w-0 flex-1"><span class="set-label">{{ t('ai.profile.open') }}</span><span class="set-hint">{{ profileText }}</span></span>
      <AppIcon name="forward" class="set-chevron" />
    </button>
  </div>
</template>
