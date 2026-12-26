<script setup lang="ts">
// Belastung der letzten 7 Tage gegen die letzten 4 Wochen.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAppStore, zoneClass } from '@/stores/app';
import { formatNumber } from '@/lib/format';

const { loadInfo, loadZone } = storeToRefs(useAppStore());
/** Position auf der ACWR-Skala (0,4 bis 2,0) in Prozent. */
const acwrPos = computed(() => Math.min(100, Math.max(0, (((loadInfo.value.ratio ?? 0) - 0.4) / 1.6) * 100)));
</script>

<template>
  <div data-test="plan-load" class="glass-panel rounded-3xl p-5">
      <div class="mb-4 flex">
          <span class="rounded-full border px-3 py-1 text-micro font-black caps tracking-widest" :class="zoneClass(loadZone.tone)">{{ loadZone.label }}</span>
      </div>
      <!-- Spaltenbreite nach Inhalt: «Соотношение» passt bei 320 px in kein Drittel -->
      <div class="mb-3 grid grid-cols-[repeat(3,auto)] gap-2 text-center">
          <div class="rounded-xl border border-white/5 bg-black/20 px-2 py-3"><div class="stat-label">{{ t('plan.acute') }}</div><div class="mt-1 font-mono text-lg font-black text-white">{{ loadInfo.acute }}</div></div>
          <div class="rounded-xl border border-white/5 bg-black/20 px-2 py-3"><div class="stat-label">{{ t('plan.chronic') }}</div><div class="mt-1 font-mono text-lg font-black text-white">{{ loadInfo.chronic }}</div></div>
          <div class="rounded-xl border border-white/5 bg-black/20 px-2 py-3"><div class="stat-label">{{ t('plan.acwr') }}</div><div class="mt-1 font-mono text-lg font-black" :class="zoneClass(loadZone.tone).split(' ')[0]">{{ loadInfo.ratio ?? '--' }}</div></div>
      </div>
      <!-- Verhältnis akut/chronisch auf einer Skala mit Zonen: wo stehe ich, wo beginnt das Risiko -->
      <div v-if="loadInfo.ratio !== null" class="mb-4 mt-1" data-test="acwr-scale">
          <div class="acwr-scale" role="img" :aria-label="t('plan.acwrScale', { ratio: loadInfo.ratio })">
              <span class="acwr-zone is-low" :style="{ flexGrow: 25 }"></span>
              <span class="acwr-zone is-optimal" :style="{ flexGrow: 31.25 }"></span>
              <span class="acwr-zone is-high" :style="{ flexGrow: 12.5 }"></span>
              <span class="acwr-zone is-danger" :style="{ flexGrow: 31.25 }"></span>
              <span class="acwr-marker" :style="{ left: `${acwrPos}%` }"></span>
          </div>
          <div class="acwr-ticks" aria-hidden="true">
              <span :style="{ left: '25%' }">{{ formatNumber(0.8, 1) }}</span><span :style="{ left: '56.25%' }">{{ formatNumber(1.3, 1) }}</span><span :style="{ left: '68.75%' }">{{ formatNumber(1.5, 1) }}</span>
          </div>
      </div>
      <p class="text-xs text-slate-300">{{ loadZone.advice }}</p>
      <p class="mt-2 font-mono text-micro text-slate-500">{{ t('plan.loadInfo', { rated: loadInfo.coverage.withRpe, total: loadInfo.coverage.total }) }}</p>
  </div>
</template>
