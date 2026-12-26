<script setup lang="ts">
// Einstellungen > Erinnerungen: ein Hauptschalter, darunter vier Anlässe mit Uhrzeit.
import { t, tn } from '@/i18n';
import type { ReminderPrefs } from '@/lib/reminders';
import { useRemindersStore } from '@/stores/reminders';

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
  <section class="set-group" data-test="settings-reminders">
    <div class="set-rows">
      <label class="set-row">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t('reminders.enable') }}</span><span class="set-hint">{{ reminders.webOnly ? t('reminders.hintWeb') : t('reminders.hintNative') }}</span></span>
        <input type="checkbox" class="set-switch" :checked="reminders.prefs.enabled" :disabled="reminders.permission === 'unsupported'" data-test="reminders-enable"
               @change="(e) => reminders.setEnabled((e.target as HTMLInputElement).checked)">
      </label>
      <p v-if="reminders.permission === 'denied'" class="set-warn" role="alert">{{ t('reminders.denied') }}</p>
      <p v-else-if="reminders.permission === 'unsupported'" class="set-note">{{ t('reminders.unsupported') }}</p>
      <template v-if="reminders.prefs.enabled">
        <div v-for="row in REMINDER_ROWS" :key="row.key" class="set-row is-double" :data-reminder="row.key">
          <label class="flex min-h-[2.75rem] cursor-pointer items-center gap-3">
            <span class="set-label flex-1">{{ t(`reminders.${row.key}`) }}</span>
            <input type="checkbox" class="set-switch" :checked="reminders.prefs[row.key]" @change="(e) => toggleRow(row, (e.target as HTMLInputElement).checked)">
          </label>
          <div v-if="reminders.prefs[row.key]" class="flex items-center gap-3">
            <span class="set-hint min-w-0 flex-1">{{ t(row.hint) }}</span>
            <input type="time" step="300" class="field h-11 w-[8rem] flex-shrink-0 rounded-lg px-2 text-center font-mono text-sm" :value="reminders.prefs[row.time]"
                   :aria-label="t('reminders.timeLabel', { what: t(`reminders.${row.key}`) })" @change="(e) => setRowTime(row, (e.target as HTMLInputElement).value)">
          </div>
        </div>
      </template>
    </div>
    <div v-if="reminders.prefs.enabled" class="mt-2 flex items-center justify-between gap-3">
      <p class="set-hint" data-test="reminders-count">{{ tn('reminders.scheduled', reminders.scheduled.length) }}</p>
      <button type="button" class="set-link flex-shrink-0" @click="reminders.test()">{{ t('reminders.test') }}</button>
    </div>
  </section>
</template>
