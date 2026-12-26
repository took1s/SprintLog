<script setup lang="ts">
// Einstellungen > Daten: was schon auf dem Server liegt, und die eigenen Daten herunterladen.
import { storeToRefs } from 'pinia';
import { t, tn } from '@/i18n';
import { useAppStore } from '@/stores/app';
import AppIcon from '@/components/AppIcon.vue';

const app = useAppStore();
const { failedCount, online, syncing, unsentCount } = storeToRefs(app);
</script>

<template>
  <section class="set-group">
    <p class="flex items-center gap-2.5 text-[17px] font-semibold text-white" role="status" data-test="settings-sync">
      <span class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :class="failedCount ? 'bg-red-400' : unsentCount || syncing ? 'bg-orange-300' : 'bg-emerald-400'" aria-hidden="true"></span>
      {{ syncing ? t('settings.syncing') : unsentCount ? tn('sync.pending', unsentCount) : failedCount ? tn('sync.failed', failedCount) : t('settings.allSynced') }}
    </p>
    <p v-if="!online" class="set-note">{{ t('sync.disconnected') }}</p>
    <button v-if="unsentCount" type="button" class="cyber-btn mt-4 min-h-[3rem] w-full rounded-xl px-4 text-[15px] font-bold" :disabled="syncing" data-test="settings-sync-now" @click="app.syncAll()">{{ tn('settings.syncNow', unsentCount) }}</button>
  </section>

  <section class="set-group">
    <h3 class="set-title">{{ t('settings.export.title') }}</h3>
    <div class="set-rows">
      <button type="button" class="set-row" data-test="export-csv" @click="app.exportData('csv')">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t('settings.export.csv') }}</span><span class="set-hint">{{ t('settings.export.csvHint') }}</span></span>
        <AppIcon name="download" class="set-chevron" />
      </button>
      <button type="button" class="set-row" data-test="export-json" @click="app.exportData('json')">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t('settings.export.json') }}</span><span class="set-hint">{{ t('settings.export.jsonHint') }}</span></span>
        <AppIcon name="download" class="set-chevron" />
      </button>
    </div>
    <p class="set-note">{{ t('settings.deviceOnly') }}</p>
  </section>
</template>
