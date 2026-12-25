<script setup lang="ts">
import { t, tn, locale, setLocale, SUPPORTED_LOCALES, LOCALE_NAMES } from '@/i18n';

const TOGGLES = ['autoTimer', 'sound', 'duckMusic', 'countdown', 'vibration', 'wakeLock', 'showTechnique', 'rpePrompt', 'expertTerms', 'useRir', 'motivation', 'showProtein'] as const;
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useAppStore } from '@/stores/app';
import AccountSecurity from '@/components/AccountSecurity.vue';
import { formatDate } from '@/lib/format';
import { appearance, activeScheme, inSeason, isSky, setScheme, setSkyMode, setTheme, skyModeOf, SCHEMES, OTHER_THEMES, THEME_SWATCHES } from '@/lib/theme';
import type { SkyMode } from '@/lib/sky';
import { APP_ICON_CHOICES, appIconChoice, appIconNative, resolveAppIcon, setAppIcon, type AppIconChoice } from '@/lib/appIcon';
import { isNative } from '@/lib/native';
import { useAiStore, type POSITIONS } from '@/stores/ai';
import { useOnboardingStore } from '@/stores/onboarding';
import { SPORTS } from '@/lib/onboarding';
import { useGuideStore } from '@/stores/guide';
import { useTourStore } from '@/stores/tour';
import AppIcon from '@/components/AppIcon.vue';
import { useRemindersStore } from '@/stores/reminders';
import type { ReminderPrefs } from '@/lib/reminders';
import { vSheetDrag } from '@/lib/gestures';
type Position = (typeof POSITIONS)[number];
const ai = useAiStore();
/** RIR ist eine Spielart der Fachbegriffe - ohne sie gibt es nichts umzuschalten. */
const toggles = computed(() => TOGGLES.filter((k) => k !== 'useRir' || useAppStore().settings.expertTerms));
const onboarding = useOnboardingStore();
const guide = useGuideStore();
function startTour() { useAppStore().settingsOpen = false; useTourStore().start(); }
const shownSport = computed(() => onboarding.sport ?? 'football');
/** Der Plan enthält noch Spiel- oder Team-Tage: nichts still ändern, nur darauf hinweisen. */
const leftoverDays = computed(() => !!((useAppStore().activeProgram?.matchDays ?? 0) | (useAppStore().activeProgram?.teamDays ?? 0)));

const app = useAppStore();
const { deleteAccount, failedCount, online, profile, settings, settingsOpen, syncing, unsentCount, user } = storeToRefs(app);
const { confirmDeleteAccount, exportData, logout, syncAll } = app;

// ---------- Aussehen ----------
const SKY_MODES: readonly SkyMode[] = ['auto', 'day', 'night', 'red'];
/** Aufgeklappt, wenn gerade eines davon aktiv ist - sonst fände man die eigene Wahl nicht. */
const otherThemes = ref(!isSky(appearance.value.theme));

// ---------- App-Icon ----------
const ICON_SRC = { default: '/brand/icon.svg', halloween: '/brand/icon-halloween.svg' } as const;
const iconPreview = (c: AppIconChoice) => ICON_SRC[resolveAppIcon(c)];
const iconHint = computed(() => {
  if (isNative()) return appIconNative.value ? t('appearance.icon.nativeHint') : t('appearance.icon.unsupported');
  return t('appearance.icon.webHint');
});
const pickIcon = (c: AppIconChoice) => { void setAppIcon(c); };

// ---------- Erinnerungen ----------
const reminders = useRemindersStore();
const REMINDER_ROWS = [
  { key: 'routines', time: 'routineTime', hint: 'reminders.routinesHint' },
  { key: 'checkIn', time: 'checkInTime', hint: 'reminders.checkInHint' },
  { key: 'today', time: 'todayTime', hint: 'reminders.todayHint' },
  { key: 'report', time: 'reportTime', hint: 'reminders.reportHint' },
] as const;
type ReminderRow = (typeof REMINDER_ROWS)[number];
const toggleRow = (row: ReminderRow, on: boolean) => reminders.update({ [row.key]: on } as Partial<ReminderPrefs>);
const setRowTime = (row: ReminderRow, value: string) => { if (value) reminders.update({ [row.time]: value } as Partial<ReminderPrefs>); };
</script>

<template>
  <transition name="sheet">
      <div v-if="settingsOpen" class="fixed inset-0 z-40 flex items-end justify-center bg-ink/80 sm:items-center" @click.self="settingsOpen = false">
          <div v-sheet-drag="() => (settingsOpen = false)" class="glass-panel modal-panel max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-6 sm:rounded-3xl sm:p-8" role="dialog" aria-modal="true" :aria-label="t('settings.title')">
              <div class="mb-6 flex items-start justify-between">
                  <div>
                      <h3 class="display text-2xl text-white">{{ t('settings.title') }}</h3>
                      <p class="mt-1 font-mono text-tiny caps tracking-widest text-slate-400">
                          {{ user?.username }}<template v-if="profile"> · {{ t('settings.since', { date: formatDate(profile.createdAt, { month: 'short', year: 'numeric' }) }) }} · {{ tn('units.workouts', profile.workoutCount) }}</template>
                      </p>
                  </div>
                  <button @click="settingsOpen = false" class="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white" :aria-label="t('common.close')">✕</button>
              </div>

              <button v-if="ai.enabled" type="button" @click="ai.openProfile()" class="mb-6 flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 text-left hover:border-white/20" data-test="settings-profile">
                  <svg class="h-5 w-5 flex-shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path stroke-linecap="round" d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>
                  <span class="min-w-0 flex-1">
                      <span class="block font-bold text-white">{{ t('ai.profile.open') }}</span>
                      <span class="block truncate text-xs text-slate-400">{{ ai.profileFilled ? [ai.profile.position ? t(`ai.profile.positions.${ai.profile.position as Position}`) : null, ai.profile.level].filter(Boolean).join(' · ') || t('ai.profile.intro') : t('ai.profile.hint') }}</span>
                  </span>
                  <span class="text-slate-400" aria-hidden="true">›</span>
              </button>

              <h4 class="label-xs mb-3 text-accent">{{ t('settings.sport.title') }}</h4>
              <div class="mb-2 flex gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" :aria-label="t('settings.sport.title')" data-test="settings-sport">
                  <button v-for="s in SPORTS" :key="s" type="button" role="radio" :aria-checked="shownSport === s" :data-sport-option="s" @click="onboarding.setSport(s)"
                          class="min-h-[2.75rem] flex-1 rounded-lg py-2 text-xs font-bold transition-colors" :class="shownSport === s ? 'bg-surface text-white shadow-sm' : 'text-slate-400'">{{ t(`onboarding.sports.${s}.name`) }}</button>
              </div>
              <p class="mb-6 text-xs leading-relaxed text-slate-400" data-test="settings-sport-hint">{{ onboarding.football ? t('settings.sport.football') : leftoverDays ? t('settings.sport.leftover') : t('settings.sport.solo') }}</p>

              <button type="button" class="mb-6 flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-left hover:border-white/20" data-test="settings-tour" @click="startTour">
                  <AppIcon name="coach" class="h-5 w-5 flex-shrink-0 text-accent" />
                  <span class="min-w-0 flex-1"><span class="block font-bold text-white">{{ t('tour.repeat') }}</span><span class="block text-xs text-slate-400">{{ t('tour.repeatHint') }}</span></span>
                  <span class="text-slate-400" aria-hidden="true">›</span>
              </button>

              <h4 class="label-xs mb-3 text-accent">{{ t('appearance.title') }}</h4>
              <div class="mb-3 grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('appearance.look')">
                  <button v-for="m in SKY_MODES" :key="m" type="button" role="radio" :aria-checked="skyModeOf(appearance) === m" :data-sky-option="m" @click="setSkyMode(m)"
                          class="rounded-2xl border-2 p-2 text-left transition-colors" :class="skyModeOf(appearance) === m ? 'border-accent' : 'border-white/10 hover:border-white/20'">
                      <span class="sky-swatch" :data-mode="m" aria-hidden="true"></span>
                      <span class="mt-2 block px-1 text-sm font-bold text-white">{{ t(`appearance.modes.${m}.name`) }}</span>
                      <span class="block px-1 pb-1 text-[11px] leading-tight text-slate-400">{{ t(`appearance.modes.${m}.description`) }}</span>
                  </button>
              </div>
              <p class="mb-3 px-1 text-xs text-slate-400" data-test="picture-note">{{ t('appearance.pictureNote') }}</p>
              <button type="button" class="mb-3 flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-left hover:border-white/20" :aria-expanded="otherThemes" data-test="other-themes" @click="otherThemes = !otherThemes">
                  <span class="min-w-0 flex-1"><span class="block font-bold text-white">{{ t('appearance.other') }}</span><span class="block text-xs text-slate-400">{{ isSky(appearance.theme) ? t('appearance.otherHint') : t(`appearance.themes.${appearance.theme}.name`) }}</span></span>
                  <svg class="h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition-transform duration-200" :class="{ 'rotate-90': otherThemes }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>
              </button>
              <div v-if="otherThemes" class="mb-3 grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('appearance.theme')">
                  <button v-for="name in OTHER_THEMES" :key="name" type="button" role="radio" :aria-checked="appearance.theme === name" @click="setTheme(name)" :data-theme-option="name"
                          class="rounded-2xl border-2 p-2 text-left transition-colors" :class="appearance.theme === name ? 'border-accent' : 'border-white/10 hover:border-white/20'">
                      <!-- Miniatur in den echten Farben des Themes (aktuelles Schema) -->
                      <span class="flex h-14 items-end gap-1.5 rounded-xl p-2" :style="{ background: THEME_SWATCHES[name][activeScheme][0] }" aria-hidden="true">
                          <span class="h-8 flex-1 rounded-md" :style="{ background: THEME_SWATCHES[name][activeScheme][1] }"></span>
                          <span class="h-8 w-8 rounded-md" :style="{ background: THEME_SWATCHES[name][activeScheme][2] }"></span>
                      </span>
                      <span class="mt-2 flex items-center gap-1.5 px-1 text-sm font-bold text-white">{{ t(`appearance.themes.${name}.name`) }}
                          <span v-if="inSeason(name)" class="rounded-full bg-accent/15 px-1.5 py-0.5 text-micro font-black caps text-accent tracking-label">{{ t('appearance.season') }}</span>
                      </span>
                      <span class="block px-1 pb-1 text-[11px] leading-tight text-slate-400">{{ t(`appearance.themes.${name}.description`) }}</span>
                  </button>
              </div>
              <!-- Hell/Dunkel gehört zu den anderen Themes; mit Himmel bestimmt es der Modus -->
              <div v-if="otherThemes && !isSky(appearance.theme)" class="flex gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" :aria-label="t('appearance.scheme')">
                  <button v-for="scheme in SCHEMES" :key="scheme" type="button" role="radio" :aria-checked="appearance.scheme === scheme" @click="setScheme(scheme)"
                          class="flex-1 rounded-lg py-2 text-xs font-bold transition-colors" :class="appearance.scheme === scheme ? 'bg-surface text-white shadow-sm' : 'text-slate-400'">{{ t(`appearance.schemes.${scheme}`) }}</button>
              </div>

              <h4 class="label-xs mb-3 mt-6 text-accent">{{ t('appearance.icon.title') }}</h4>
              <div class="mb-2 grid grid-cols-3 gap-2" role="radiogroup" :aria-label="t('appearance.icon.title')">
                  <button v-for="c in APP_ICON_CHOICES" :key="c" type="button" role="radio" :aria-checked="appIconChoice === c" @click="pickIcon(c)" :data-icon-option="c"
                          class="flex min-h-[2.75rem] flex-col items-center gap-2 rounded-2xl border-2 px-2 py-3 transition-colors" :class="appIconChoice === c ? 'border-accent' : 'border-white/10 hover:border-white/20'">
                      <!-- Vorschau: so sieht das Symbol auf dem Home-Bildschirm aus (bei "Automatisch": das gerade gültige) -->
                      <img :src="iconPreview(c)" alt="" width="48" height="48" class="h-12 w-12 rounded-[0.8rem] shadow-sm" aria-hidden="true">
                      <span class="text-center text-xs font-bold leading-tight text-white">{{ t(`appearance.icon.${c}`) }}</span>
                  </button>
              </div>
              <p class="mb-6 text-[11px] leading-relaxed text-slate-400" data-test="icon-hint">{{ iconHint }}</p>

              <h4 class="label-xs mb-3 text-accent">{{ t('common.language') }}</h4>
              <div class="mb-6 grid grid-cols-3 gap-2" role="radiogroup" :aria-label="t('common.language')">
                  <button v-for="code in SUPPORTED_LOCALES" :key="code" type="button" role="radio" :aria-checked="locale === code" @click="setLocale(code)"
                          class="chip" :class="locale === code ? 'chip-active' : 'chip-idle'" :lang="code">{{ LOCALE_NAMES[code] }}</button>
              </div>

              <h4 class="label-xs mb-3 text-accent">{{ t('settings.restTimer') }}</h4>
              <div class="mb-3 grid grid-cols-2 gap-3">
                  <label class="rounded-xl border border-white/5 bg-black/20 p-3">
                      <span class="stat-label">{{ t('settings.gymSeconds') }}</span>
                      <input v-model.number="settings.restGym" type="number" min="10" max="900" step="5" class="mt-1 w-full bg-transparent font-mono text-xl font-black text-white outline-none">
                  </label>
                  <label class="rounded-xl border border-white/5 bg-black/20 p-3">
                      <span class="stat-label">{{ t('settings.fieldSeconds') }}</span>
                      <input v-model.number="settings.restField" type="number" min="10" max="900" step="5" class="mt-1 w-full bg-transparent font-mono text-xl font-black text-white outline-none">
                  </label>
              </div>
              <div class="mb-6 space-y-2">
                  <label v-for="key in toggles" :key="key"
                         class="flex cursor-pointer items-center justify-between rounded-xl border border-white/5 bg-black/20 p-3">
                      <span class="text-sm text-slate-200">{{ t(`settings.toggles.${key}`) }}</span>
                      <input v-model="settings[key]" type="checkbox" class="h-5 w-5">
                  </label>
                  <label class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/20 p-3">
                      <span class="text-sm text-slate-200">{{ t('settings.guide') }}</span>
                      <input :checked="guide.on" @change="guide.setOn(($event.target as HTMLInputElement).checked)" type="checkbox" class="h-5 w-5 flex-shrink-0" data-test="settings-guide">
                  </label>
              </div>

              <h4 class="label-xs mb-3 text-accent">{{ t('reminders.title') }}</h4>
              <div class="mb-6 space-y-2" data-test="settings-reminders">
                  <label class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/20 p-3">
                      <span class="min-w-0">
                          <span class="block text-sm text-slate-200">{{ t('reminders.enable') }}</span>
                          <span class="block text-[11px] leading-snug text-slate-400">{{ reminders.webOnly ? t('reminders.hintWeb') : t('reminders.hintNative') }}</span>
                      </span>
                      <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="reminders.prefs.enabled" :disabled="reminders.permission === 'unsupported'" data-test="reminders-enable"
                             @change="(e) => reminders.setEnabled((e.target as HTMLInputElement).checked)">
                  </label>
                  <p v-if="reminders.permission === 'denied'" class="rounded-xl bg-red-500/10 px-3 py-2 text-[11px] font-bold text-red-300" role="alert">{{ t('reminders.denied') }}</p>
                  <p v-else-if="reminders.permission === 'unsupported'" class="px-1 text-[11px] text-slate-400">{{ t('reminders.unsupported') }}</p>
                  <transition name="expand">
                      <div v-if="reminders.prefs.enabled" class="expand-wrap">
                          <div class="space-y-2">
                              <div v-for="row in REMINDER_ROWS" :key="row.key" class="rounded-xl border border-white/5 bg-black/20 p-3" :data-reminder="row.key">
                                  <label class="flex cursor-pointer items-center justify-between gap-3">
                                      <span class="text-sm text-slate-200">{{ t(`reminders.${row.key}`) }}</span>
                                      <input type="checkbox" class="h-5 w-5 flex-shrink-0" :checked="reminders.prefs[row.key]" @change="(e) => toggleRow(row, (e.target as HTMLInputElement).checked)">
                                  </label>
                                  <div class="mt-2 flex items-center justify-between gap-3" :class="{ 'opacity-50': !reminders.prefs[row.key] }">
                                      <span class="min-w-0 text-[11px] leading-snug text-slate-400">{{ t(row.hint) }}</span>
                                      <input type="time" step="300" class="field h-10 w-[7rem] flex-shrink-0 rounded-lg px-2 text-center font-mono text-sm" :value="reminders.prefs[row.time]"
                                             :disabled="!reminders.prefs[row.key]" :aria-label="t('reminders.timeLabel', { what: t(`reminders.${row.key}`) })" @change="(e) => setRowTime(row, (e.target as HTMLInputElement).value)">
                                  </div>
                              </div>
                              <div class="flex items-center justify-between gap-3 px-1">
                                  <p class="text-[11px] text-slate-400" data-test="reminders-count">{{ tn('reminders.scheduled', reminders.scheduled.length) }}</p>
                                  <button type="button" class="flex-shrink-0 text-[11px] font-bold text-accent hover:underline" @click="reminders.test()">{{ t('reminders.test') }}</button>
                              </div>
                          </div>
                      </div>
                  </transition>
              </div>

              <h4 class="label-xs mb-3 text-accent">{{ t('settings.data') }}</h4>
              <div class="mb-3 grid grid-cols-2 gap-3">
                  <button @click="exportData('csv')" class="cyber-outline-btn rounded-xl py-3 text-tiny font-bold caps tracking-widest">{{ t('settings.exportCsv') }}</button>
                  <button @click="exportData('json')" class="cyber-outline-btn rounded-xl py-3 text-tiny font-bold caps tracking-widest">{{ t('settings.exportJson') }}</button>
              </div>
              <button @click="syncAll()" :disabled="syncing || !unsentCount" class="cyber-outline-btn mb-6 w-full rounded-xl py-3 text-tiny font-bold caps tracking-widest disabled:opacity-40">
                  {{ syncing ? t('settings.syncing') : unsentCount ? tn('settings.syncNow', unsentCount) : failedCount ? tn('sync.failed', failedCount) : t('settings.allSynced') }}
              </button>

              <AccountSecurity />

              <h4 class="label-xs mb-3 text-accent">{{ t('settings.account') }}</h4>
              <button @click="logout" class="mb-3 w-full rounded-xl border border-white/10 bg-white/5 py-3 text-tiny font-bold caps tracking-widest text-slate-300 hover:text-white">{{ t('settings.logout') }}</button>

              <div class="rounded-2xl border border-red-500/20 p-4">
                  <button v-if="!deleteAccount.open" @click="deleteAccount.open = true" class="min-h-[2.75rem] w-full text-tiny font-bold caps tracking-widest text-red-400">{{ t('settings.deleteAccount') }}</button>
                  <form v-else @submit.prevent="confirmDeleteAccount">
                      <p class="mb-3 text-xs text-slate-300">{{ t('settings.deleteInfo') }}</p>
                      <input v-model="deleteAccount.password" type="password" autocomplete="current-password" :placeholder="t('settings.confirmPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-sm">
                      <p v-if="deleteAccount.error" class="mb-2 font-mono text-tiny text-red-400">{{ deleteAccount.error }}</p>
                      <div class="grid grid-cols-2 gap-2">
                          <button type="button" @click="deleteAccount.open = false" class="rounded-xl bg-white/5 py-2.5 text-tiny font-bold caps tracking-widest text-slate-300">{{ t('common.cancel') }}</button>
                          <button type="submit" :disabled="deleteAccount.busy || !online" class="danger-btn rounded-xl py-2.5 text-tiny font-bold caps tracking-widest">{{ deleteAccount.busy ? '...' : t('settings.deleteForever') }}</button>
                      </div>
                  </form>
              </div>

              <p class="mt-6 text-center font-mono text-micro caps tracking-widest text-slate-600">{{ t('settings.version') }}</p>
          </div>
      </div>
  </transition>
</template>
