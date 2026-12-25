<script setup lang="ts">
// Ein Satz vom Coach beim ersten Öffnen eines Bereichs. "Verstanden" blendet ihn für immer aus.
import { t } from '@/i18n';
import { useHintsStore, type HintId } from '@/stores/hints';
import AppIcon from '@/components/AppIcon.vue';

defineProps<{ id: HintId }>();
const hints = useHintsStore();
</script>

<template>
  <div v-if="hints.visible(id)" class="mb-4 flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-3" role="note" data-test="coach-hint" :data-hint="id">
      <AppIcon name="coach" class="mt-0.5 h-5 w-5 flex-shrink-0 text-accent" />
      <p class="min-w-0 flex-1 text-sm leading-snug text-slate-200">{{ t(`hints.${id}`) }}</p>
      <button type="button" class="-my-2 -mr-1 min-h-[2.75rem] flex-shrink-0 px-2 text-xs font-bold text-accent" @click="hints.dismiss(id)">{{ t('hints.ok') }}</button>
  </div>
</template>
