<script setup lang="ts">
// Einstellungen > Konto: Zugang sichern, Datenschutz, abmelden, ganz unten löschen.
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { recoveryState } from '@/lib/accountRecovery';
import { useAppStore } from '@/stores/app';
import AccountSecurity from '@/components/AccountSecurity.vue';
import PrivacySettings from '@/components/PrivacySettings.vue';

const app = useAppStore();
const { deleteAccount, online, profile } = storeToRefs(app);
</script>

<template>
  <p v-if="recoveryState(profile) === 'none'" class="set-warn set-group" data-test="recovery-warning">{{ t('settings.recovery.warn') }}</p>
  <AccountSecurity />
  <PrivacySettings />

  <section class="set-group set-rows">
    <button type="button" class="set-row" data-test="logout" @click="app.logout()"><span class="set-label">{{ t('settings.logout') }}</span></button>
    <button v-if="!deleteAccount.open" type="button" class="set-row" data-test="delete-account" @click="deleteAccount.open = true"><span class="set-label is-danger">{{ t('settings.deleteAccount') }}</span></button>
    <form v-else class="py-4" @submit.prevent="app.confirmDeleteAccount()">
      <p class="mb-3 text-[15px] leading-relaxed text-slate-300">{{ t('settings.deleteInfo') }}</p>
      <input v-model="deleteAccount.password" type="password" autocomplete="current-password" :placeholder="t('settings.confirmPassword')" class="cyber-input mb-2 w-full rounded-xl p-3 text-base">
      <p v-if="deleteAccount.error" class="mb-2 text-sm text-red-400" role="alert">{{ deleteAccount.error }}</p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="min-h-[2.75rem] rounded-xl bg-white/5 px-2 text-sm font-bold text-slate-300" @click="deleteAccount.open = false">{{ t('common.cancel') }}</button>
        <button type="submit" :disabled="deleteAccount.busy || !online" class="danger-btn min-h-[2.75rem] rounded-xl px-2 text-sm font-bold">{{ deleteAccount.busy ? '...' : t('settings.deleteForever') }}</button>
      </div>
    </form>
  </section>
</template>
