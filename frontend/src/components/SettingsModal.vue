<script setup lang="ts">
// Einstellungen: Übersicht mit sechs Abschnitten, dahinter je eine eigene Seite im selben Fenster.
// Unter jedem Namen steht, was gerade gilt. Escape, Android-Zurück und Wischen nach rechts gehen erst zur Übersicht, dann hinaus.
import { computed, nextTick, useTemplateRef, watch, type Component } from 'vue';
import { storeToRefs } from 'pinia';
import { LOCALE_NAMES, locale, t, tn } from '@/i18n';
import { formatDate } from '@/lib/format';
import { vSheetDrag } from '@/lib/gestures';
import type { IconName } from '@/lib/icons';
import { recoveryState } from '@/lib/accountRecovery';
import { buildName, REPORT_EMAIL, reportLink } from '@/lib/report';
import { useSwipeNav } from '@/lib/scrub';
import { appearance, isSky, skyModeOf } from '@/lib/theme';
import { useAiStore, type POSITIONS } from '@/stores/ai';
import { useAppStore, type SettingsPage } from '@/stores/app';
import { useOnboardingStore } from '@/stores/onboarding';
import { useRemindersStore } from '@/stores/reminders';
import { useTourStore } from '@/stores/tour';
import { useUiStore } from '@/stores/ui';
import AppIcon from '@/components/AppIcon.vue';
import SubPage from '@/components/SubPage.vue';
import SettingsAccount from './settings/SettingsAccount.vue';
import SettingsData from './settings/SettingsData.vue';
import SettingsLook from './settings/SettingsLook.vue';
import SettingsProfile from './settings/SettingsProfile.vue';
import SettingsReminders from './settings/SettingsReminders.vue';
import SettingsTraining from './settings/SettingsTraining.vue';

const app = useAppStore();
const ai = useAiStore();
const onboarding = useOnboardingStore();
const reminders = useRemindersStore();
const ui = useUiStore();
const { failedCount, profile, settings, settingsOpen, settingsPage, syncing, unsentCount, user } = storeToRefs(app);

const PAGES: Record<SettingsPage, { icon: IconName; part: Component }> = {
  profile: { icon: 'person', part: SettingsProfile },
  training: { icon: 'gym', part: SettingsTraining },
  look: { icon: 'look', part: SettingsLook },
  reminders: { icon: 'bell', part: SettingsReminders },
  data: { icon: 'data', part: SettingsData },
  account: { icon: 'lock', part: SettingsAccount },
};
const KEYS = Object.keys(PAGES) as SettingsPage[];

// ---------- Was gerade gilt ----------
const summary = computed<Record<SettingsPage, { text: string; warn?: boolean }>>(() => {
  const { restGym: gym, restField: field } = settings.value;
  const recovery = recoveryState(profile.value);
  return {
    profile: { text: [t(`onboarding.sports.${onboarding.sport ?? 'football'}.name`), ai.enabled && ai.profile.position ? t(`ai.profile.positions.${ai.profile.position as (typeof POSITIONS)[number]}`) : '', LOCALE_NAMES[locale.value]].filter(Boolean).join(' · ') },
    training: { text: onboarding.football ? t('settings.rest.both', { gym, field }) : t('settings.rest.one', { gym }) },
    look: { text: isSky(appearance.value.theme) ? t(`appearance.modes.${skyModeOf(appearance.value) ?? 'auto'}.name`) : t(`appearance.themes.${appearance.value.theme}.name`) },
    reminders: !reminders.prefs.enabled ? { text: t('settings.remindersOff') } : reminders.permission === 'denied' ? { text: t('settings.remindersBlocked'), warn: true } : { text: t('settings.remindersOn') },
    data: syncing.value ? { text: t('settings.syncing') } : unsentCount.value ? { text: tn('sync.pending', unsentCount.value), warn: true } : failedCount.value ? { text: tn('sync.failed', failedCount.value), warn: true } : { text: t('settings.allSynced') },
    account: { text: recovery === 'codes' ? t('settings.recovery.codes', { n: profile.value?.recoveryCodesRemaining ?? 0 }) : t(`settings.recovery.${recovery ?? 'plain'}`), warn: recovery === 'none' },
  };
});

// ---------- Wege ----------
const panel = useTemplateRef<HTMLElement>('panel');
const pageBody = useTemplateRef<InstanceType<typeof SubPage>>('pageBody');
const close = () => { settingsOpen.value = false; };
const back = () => { if (settingsPage.value) settingsPage.value = null; else close(); };
const report = computed(() => reportLink({
  subject: t('settings.report.subject'), questions: t('settings.report.questions'),
  details: [`${t('settings.version')} (${buildName()})`, `${locale.value}, ${appearance.value.theme}, ${window.innerWidth}x${window.innerHeight}`, navigator.userAgent],
}));
function startTour() { close(); useTourStore().start(); }

watch(settingsPage, async (next, before) => {
  await nextTick();
  if (!settingsOpen.value || !panel.value) return;
  panel.value.scrollTop = 0;
  panel.value.querySelector<HTMLElement>(next ? '[data-back]' : `[data-settings-page="${before}"]`)?.focus({ preventScroll: true });
});
useSwipeNav(computed(() => (pageBody.value?.$el as HTMLElement | undefined) ?? null), (dir) => { if (dir < 0) back(); });
</script>

<template>
  <transition name="sheet">
    <div v-if="settingsOpen" class="settings-overlay" @click.self="close">
      <!-- Ganze Seite: nicht herunterziehen; die Anweisung sorgt dafür, dass Escape hier ankommt -->
      <div ref="panel" v-sheet-drag="back" class="settings-panel" role="dialog" aria-modal="true" :aria-label="settingsPage ? t(`settings.pages.${settingsPage}`) : t('settings.title')" data-no-sheet-drag data-test="settings">
        <div class="app-header bar-glass">
          <div class="app-header-row">
            <h2 class="app-title">{{ t('settings.title') }}</h2>
            <button type="button" class="sheet-close" :aria-label="t('common.close')" @click="close">✕</button>
          </div>
        </div>

        <SubPage v-if="settingsPage" :key="settingsPage" ref="pageBody" :title="t(`settings.pages.${settingsPage}`)" test="settings-back" class="settings-body swipe-nav" :data-page="settingsPage" @back="back">
          <component :is="PAGES[settingsPage].part" />
        </SubPage>

        <div v-else class="settings-body">
          <div class="frame-top">
            <p class="display break-words text-3xl text-white">{{ user?.username }}</p>
            <p v-if="profile" class="mt-1 text-[15px] text-slate-300">{{ t('settings.since', { date: formatDate(profile.createdAt, { month: 'short', year: 'numeric' }) }) }} · {{ tn('units.workouts', profile.workoutCount) }}</p>
          </div>
          <div class="frame-sheet">
            <nav class="set-nav -mt-3" :aria-label="t('settings.title')">
              <button v-for="key in KEYS" :key="key" type="button" class="set-row" :data-settings-page="key" @click="settingsPage = key">
                <AppIcon :name="PAGES[key].icon" class="set-nav-icon" />
                <span class="min-w-0 flex-1"><span class="set-label">{{ t(`settings.pages.${key}`) }}</span><span class="set-hint" :class="{ 'is-warn': summary[key].warn }">{{ summary[key].text }}</span></span>
                <AppIcon name="forward" class="set-chevron" />
              </button>
            </nav>
            <div class="mt-auto pt-1">
              <div class="flex flex-wrap justify-between gap-x-6">
                <button type="button" class="set-link" data-test="settings-tour" @click="startTour">{{ t('tour.repeat') }}</button>
                <!-- Ohne Mail-Programm passiert beim Antippen nichts: darum steht die Adresse zusätzlich im Hinweis -->
                <a class="set-link" :href="report" data-test="settings-report" @click="ui.toast(t('settings.report.fallback', { email: REPORT_EMAIL }), 'info')">{{ t('settings.report.button') }}</a>
              </div>
              <p class="text-[13px] text-slate-400">{{ t('settings.version') }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </transition>
</template>
