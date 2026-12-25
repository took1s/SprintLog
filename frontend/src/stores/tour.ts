// Rundgang: Zustand. Startet einmal nach den Start-Fragen und jederzeit aus den Einstellungen.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { TOUR } from '../lib/tour';
import { useAppStore } from './app';

export const useTourStore = defineStore('tour', () => {
  const open = ref(false);
  const index = ref(0);
  const step = computed(() => TOUR[index.value]!);
  const last = computed(() => index.value === TOUR.length - 1);

  function show(i: number) {
    index.value = i;
    useAppStore().tab = step.value.tab;
  }
  function start() { open.value = true; show(0); }
  function next() { if (last.value) finish(); else show(index.value + 1); }
  function back() { if (index.value > 0) show(index.value - 1); }
  /** Fertig oder abgebrochen: zurück zum Start, dort liegt die Hauptaktion. */
  function finish() {
    if (!open.value) return;
    open.value = false;
    useAppStore().tab = 'Home';
  }

  return { open, index, step, last, start, next, back, finish };
});
