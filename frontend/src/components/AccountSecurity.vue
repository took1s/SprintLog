<script setup lang="ts">
import { t } from '@/i18n';
// Einstellungen > Sicherheit: E-Mail für den Passwort-Reset, Passwort ändern, Wiederherstellungscodes, überall abmelden.
import { storeToRefs } from 'pinia';
import { useAppStore } from '@/stores/app';
import AppIcon from '@/components/AppIcon.vue';

const app = useAppStore();
const { profile, security, authOptions, online } = storeToRefs(app);
const { openSecurity, changePassword, saveEmail, regenerateRecoveryCodes, logoutEverywhere } = app;

const toggle = (section: 'password' | 'email' | 'codes') => openSecurity(security.value.section === section ? '' : section);
</script>

<template>
  <section class="set-group" data-test="security">
    <h3 class="set-title">{{ t('security.title') }}</h3>
    <div class="set-rows">
      <!-- E-Mail -->
      <div v-if="authOptions.emailEnabled">
        <button type="button" :aria-expanded="security.section === 'email'" @click="toggle('email')" class="set-row">
          <span class="min-w-0 flex-1">
            <span class="set-label">{{ t('security.email') }}</span>
            <span class="set-hint" :class="profile?.emailVerified ? 'text-emerald-400' : profile?.email ? 'text-orange-300' : ''">
              {{ profile?.email ? (profile.emailVerified ? t('security.emailConfirmed') : t('security.emailUnconfirmed')) : t('security.emailNotSet') }}
            </span>
          </span>
          <AppIcon name="forward" class="set-chevron transition-transform duration-200" :class="{ 'rotate-90': security.section === 'email' }" />
        </button>
        <form v-if="security.section === 'email'" @submit.prevent="saveEmail()" class="set-form">
          <p v-if="profile?.email" class="mb-2 break-all text-sm text-slate-400">{{ profile.email }}</p>
          <input v-model="security.email" type="email" autocomplete="email" :placeholder="t('security.emailPlaceholder')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
          <input v-model="security.current" type="password" autocomplete="current-password" :placeholder="t('settings.confirmPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
          <div class="grid grid-cols-2 gap-2">
            <button type="button" v-if="profile?.email" @click="saveEmail(true)" :disabled="security.busy || !security.current" class="rounded-xl bg-white/5 min-h-[2.75rem] text-sm font-bold text-slate-300 disabled:opacity-40">{{ t('common.remove') }}</button>
            <button type="submit" :disabled="security.busy || !online" class="cyber-btn min-h-[2.75rem] rounded-xl text-sm font-bold" :class="{ 'col-span-2': !profile?.email }">{{ profile?.email && !profile.emailVerified ? t('security.resend') : t('common.save') }}</button>
          </div>
        </form>
      </div>

      <!-- Passwort -->
      <div>
        <button type="button" :aria-expanded="security.section === 'password'" @click="toggle('password')" class="set-row">
          <span class="min-w-0 flex-1">
            <span class="set-label">{{ t('security.changePassword') }}</span>
            <span class="set-hint">{{ t('security.logsOutOthers') }}</span>
          </span>
          <AppIcon name="forward" class="set-chevron transition-transform duration-200" :class="{ 'rotate-90': security.section === 'password' }" />
        </button>
        <form v-if="security.section === 'password'" @submit.prevent="changePassword" class="set-form">
          <input v-model="security.current" type="password" autocomplete="current-password" :placeholder="t('security.currentPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
          <input v-model="security.next" type="password" autocomplete="new-password" :placeholder="t('security.newPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
          <button type="submit" :disabled="security.busy || !online" class="cyber-btn min-h-[2.75rem] w-full rounded-xl text-sm font-bold">{{ security.busy ? '...' : t('security.changePassword') }}</button>
        </form>
      </div>

      <!-- Wiederherstellungscodes -->
      <div>
        <button type="button" :aria-expanded="security.section === 'codes'" @click="toggle('codes')" class="set-row">
          <span class="min-w-0 flex-1">
            <span class="set-label">{{ t('security.codes') }}</span>
            <span class="set-hint" :class="(profile?.recoveryCodesRemaining ?? 10) <= 2 ? 'text-orange-300' : ''">
              {{ profile ? t('security.codesLeft', { n: profile.recoveryCodesRemaining }) : '' }}
            </span>
          </span>
          <AppIcon name="forward" class="set-chevron transition-transform duration-200" :class="{ 'rotate-90': security.section === 'codes' }" />
        </button>
        <form v-if="security.section === 'codes'" @submit.prevent="regenerateRecoveryCodes" class="set-form">
          <p class="mb-2 text-sm text-slate-400">{{ t('security.codesInfo') }}</p>
          <input v-model="security.current" type="password" autocomplete="current-password" :placeholder="t('settings.confirmPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
          <button type="submit" :disabled="security.busy || !online" class="cyber-btn min-h-[2.75rem] w-full rounded-xl text-sm font-bold">{{ t('security.generate') }}</button>
        </form>
      </div>

      <p v-if="security.error" class="py-2 text-sm text-red-400" role="alert">{{ security.error }}</p>
      <p v-if="security.notice" class="my-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-300" role="status">{{ security.notice }}</p>

      <button type="button" @click="logoutEverywhere" :disabled="!online" class="set-row disabled:opacity-40"><span class="set-label">{{ t('security.logoutAll') }}</span></button>
    </div>
  </section>
</template>
