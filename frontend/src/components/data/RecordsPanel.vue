<script setup lang="ts">
import { t, tn } from '@/i18n';
import { exerciseName } from '@/i18n/content';
import { storeToRefs } from 'pinia';
import { useAppStore, recordHeadline } from '@/stores/app';
import { recordDate } from '@/lib/dataTiles';
import { formatDate, formatNumber, formatSeconds } from '@/lib/format';

const app = useAppStore();
const { recordList } = storeToRefs(app);
const { openProgress } = app;
</script>

<template>
  <div class="rec-list">
      <p v-if="recordList.some((r) => r.gym)" class="px-1 text-[11px] leading-snug text-slate-400">{{ t('records.perGym') }}</p>
      <button v-for="r in recordList" :key="r.key + (r.gym ?? '')" @click="openProgress(r.key)" class="rec-row">
          <div class="min-w-0">
              <div class="flex min-w-0 items-center gap-2">
                  <span class="truncate font-bold text-white">{{ exerciseName(r.exerciseId, r.name) }}</span>
                  <span v-if="r.gym" class="ex-tag flex-shrink-0" data-test="record-gym">{{ r.gym }}</span>
              </div>
              <div class="mt-1 flex flex-wrap gap-x-3 font-mono text-tiny text-slate-500">
                  <span>{{ tn('units.sessions', r.sessions) }}</span>
                  <span v-if="r.maxE1RM && !r.isAssisted">{{ t('records.e1rm', { value: formatNumber(r.maxE1RM.value) }) }}</span>
                  <span v-if="r.isAssisted">{{ t('workout.assisted') }}</span>
                  <span v-if="r.trackingType === 'Cardio' && r.maxPower">{{ formatNumber(r.maxPower.value, 0) }} {{ t('units.w') }}</span>
                  <span v-if="r.trackingType === 'Cardio' && r.maxDistance">{{ formatNumber(r.maxDistance.value / 1000, 2) }} {{ t('units.km') }}</span>
                  <span v-if="r.maxVolume">{{ t('records.bestSet', { value: formatNumber(r.maxVolume.value, 0) }) }}</span>
                  <!-- Halten mit Zusatzgewicht: Bestzeit je Gewicht -->
                  <template v-if="r.trackingType === 'Duration' && r.holds.some((h) => h.weight > 0)">
                      <span v-for="h in r.holds" :key="h.weight" class="whitespace-nowrap" data-test="hold-record">{{ h.weight ? `${formatNumber(h.weight, 2)} ${t('units.kg')}` : t('records.noWeight') }}: {{ formatSeconds(h.value) }}</span>
                  </template>
                  <span v-if="r.maxDistance && r.trackingType === 'DistanceTime'">{{ t('records.maxDistance', { value: formatNumber(r.maxDistance.value) }) }}</span>
              </div>
          </div>
          <div class="ml-3 flex-shrink-0 text-right">
              <div class="font-mono text-base font-black text-yellow-400">{{ recordHeadline(r) }}</div>
              <div class="font-mono text-tiny text-slate-500">{{ formatDate(recordDate(r), { day: '2-digit', month: 'short', year: '2-digit' }) }}</div>
          </div>
      </button>
  </div>
</template>

<style scoped>
/* Eine Liste statt vieler gleicher Karten: nur Trennlinien */
.rec-row { display: flex; width: 100%; min-height: 4rem; align-items: center; justify-content: space-between; border-bottom: 1px solid rgb(var(--c-fg) / 0.14); padding: 0.75rem 0; text-align: left; }
.rec-row:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; }
.rec-list > :first-child { padding-top: 0; }
</style>
