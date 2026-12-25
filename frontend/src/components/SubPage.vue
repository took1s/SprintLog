<script setup lang="ts">
// Innere Seite von «План» und «Данные» im selben Rahmen wie die vier Hauptseiten: oben der Name, zugleich der Weg zurück,
// darunter das gemeinsame Blatt mit dem Inhalt.
import { useTemplateRef } from 'vue';
import { t } from '@/i18n';
import { useSwipeNav } from '@/lib/scrub';

defineProps<{ title: string; /** data-test der Zurück-Taste */ test: string; /** Platz für die Leiste der laufenden Einheit */ session?: boolean }>();
const emit = defineEmits<{ back: [] }>();
const button = useTemplateRef<HTMLButtonElement>('button');
// Nach rechts wischen = zurück
const root = useTemplateRef<HTMLElement>('root');
useSwipeNav(root, (dir) => { if (dir < 0) emit('back'); });
defineExpose({ focus: () => button.value?.focus({ preventScroll: true }) });
</script>

<template>
  <div ref="root" class="frame sub-page swipe-nav">
    <div class="frame-top">
      <h1>
        <button ref="button" type="button" class="sub-back display" data-back :data-test="test" @click="emit('back')">
          <svg class="h-6 w-6 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 6l-6 6 6 6"/></svg>
          <span class="sr-only">{{ t('data.back') }}: </span><span class="sub-title">{{ title }}</span>
        </button>
      </h1>
    </div>
    <div class="frame-sheet" :class="{ 'has-session': session }"><slot /></div>
  </div>
</template>

<style scoped>
.sub-back { display: flex; min-height: 2.75rem; max-width: 100%; align-items: center; gap: 0.5rem; margin: -0.5rem 0 -0.5rem -0.375rem; padding-right: 0.75rem; text-align: left; font-size: 1.75rem; line-height: 1.15; color: rgb(var(--c-fg)); }
.sub-back svg { color: rgb(var(--c-fg-2)); }
.sub-back:focus-visible { outline: 2px solid rgb(var(--accent-ring)); outline-offset: 2px; border-radius: var(--r-md); }
.sub-title { min-width: 0; overflow-wrap: break-word; hyphens: auto; }
/* Das Blatt ist schon der Rahmen: keine Karte um den ganzen Inhalt, Karten darin flach */
.frame-sheet :deep(.glass-panel:not(.modal-panel)) { border-color: rgb(var(--c-fg) / 0.1); background: rgb(var(--c-fg) / 0.04); box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
.frame-sheet > :slotted(.glass-panel:not(.modal-panel)) { padding: 0; border: 0; border-radius: 0; background: none; }
.frame-sheet :deep(.catalog-list.glass-panel:not(.modal-panel)) { margin: 0 -0.5rem 0 -1rem; border: 0; background: none; }
.frame-sheet > :slotted(section + section) { margin-top: 2rem; }
</style>
