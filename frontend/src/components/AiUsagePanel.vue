<script setup lang="ts">
// Verbrauch des KI-Coachs in einfachen Worten: was heute schon weg ist, was etwas kostet und wann es neu beginnt.
import { computed } from 'vue';
import { t, tn } from '@/i18n';
import { formatTime } from '@/lib/format';
import { nextQuotaReset } from '@/lib/aiUsage';
import { useAiStore } from '@/stores/ai';
import { useAppStore } from '@/stores/app';

const ai = useAiStore();
const app = useAppStore();
const limit = computed(() => ai.status?.dailyLimit ?? 0);
const used = computed(() => Math.max(0, limit.value - (ai.status?.remaining ?? 0)));
const percent = computed(() => (limit.value ? Math.min(100, Math.round((used.value / limit.value) * 100)) : 0));
const KINDS = ['quick', 'deep', 'plan', 'analysis'] as const;
</script>

<template>
  <section class="border-b border-white/5 px-6 py-3 text-sm text-slate-300" :aria-label="t('ai.usage.title')" data-test="ai-usage">
      <p class="font-bold text-white" data-test="ai-usage-used">{{ t('ai.usage.used', { used, limit }) }}</p>
      <div class="mt-2 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" :aria-label="t('ai.usage.title')" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
          <div class="h-full rounded-full bg-accent" :style="{ width: `${percent}%` }"></div>
      </div>
      <dl class="mt-3 space-y-1">
          <div v-for="k in KINDS" :key="k" class="flex items-baseline justify-between gap-3" :data-usage="k">
              <dt class="min-w-0">{{ t(`ai.usage.${k}`) }}</dt>
              <dd class="flex-shrink-0 text-slate-400">{{ tn('ai.usage.points', ai.cost(k)) }}</dd>
          </div>
      </dl>
      <p class="mt-3 text-xs leading-snug text-slate-400">{{ t('ai.usage.reset', { time: formatTime(nextQuotaReset(app.clockDate)) }) }}</p>
  </section>
</template>
