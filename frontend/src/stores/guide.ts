// Übungskarte öffnet sich Anfängern von selbst, bevor sie eine Übung zum ersten Mal machen.
// An nur für Konten, die in den Start-Fragen "Anfänger" gewählt haben, oder per Schalter in den Einstellungen.
// Rein lokal (kein Server): funktioniert ohne Netz; auf einem zweiten Gerät bleibt es aus.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { currentBlock, freshlyAdded, type GuideBlock } from '../lib/guide';
import { readJson, userKeys, writeJson } from '../lib/storage';
import { useAiStore } from './ai';
import { useAppStore } from './app';
import { useGoalsStore } from './goals';
import { useTourStore } from './tour';
import { useUiStore } from './ui';

export const useGuideStore = defineStore('guide', () => {
  const app = () => useAppStore();
  const on = ref(false);
  /** Übungen, deren Karte schon offen war (auch von Hand). */
  const seen = ref<number[]>([]);
  const focus = ref<number | null>(null);

  const key = () => { const u = app().user; return u ? userKeys(u.userId).guide : null; };
  function persist() { const k = key(); if (k) writeJson(k, { on: on.value, seen: seen.value }); }
  function hydrate() {
    const k = key();
    const s = k ? readJson<{ on?: unknown; seen?: unknown } | null>(k, null) : null;
    on.value = s?.on === true;
    seen.value = Array.isArray(s?.seen) ? s.seen.filter((x): x is number => typeof x === 'number') : [];
    focus.value = null;
  }
  function setOn(value: boolean) { on.value = value; persist(); }
  function markSeen(id: number) {
    if (seen.value.includes(id)) return;
    seen.value = [...seen.value, id];
    persist();
  }
  function clear() { on.value = false; seen.value = []; focus.value = null; }

  const blocks = computed<GuideBlock[]>(() => app().workoutBlocks.map((b) => ({ id: b.exercise.id, sets: b.sets.length, done: b.done })));
  /** Neue Übung in eine Einheit geholt, in der sonst nichts mehr offen ist: die kommt jetzt dran. */
  function blocksChanged(now: readonly GuideBlock[], before: readonly GuideBlock[]) { focus.value = freshlyAdded(now, before) ?? focus.value; }

  /** Etwas liegt über der Einheit oder wartet auf eine Antwort. */
  const covered = computed(() => {
    const a = app();
    return a.picker.open || a.setModal.open || a.customModal.open || a.finishModal.open || a.settingsOpen || !!a.exerciseInfo || !!a.holdTimer
      || !!a.summary || a.noteSheetFor != null || !!a.recoveryCodes || useTourStore().open || useUiStore().dialog.open || useAiStore().open || useGoalsStore().draft.open
      // "Wie schwer war das?" zuerst beantworten lassen, spätestens mit dem Ende der Pause geht es weiter
      || (!!a.rpePrompt && (a.timerActive || !a.settings.autoTimer));
  });

  /** Übung, deren Karte jetzt aufgehen soll. */
  const due = computed<number | null>(() => {
    const a = app();
    if (!on.value || a.isEditing || covered.value) return null;
    const id = currentBlock(blocks.value, focus.value);
    if (id == null || seen.value.includes(id) || (a.records.get(`id:${id}`)?.sessions ?? 0) > 0) return null;
    return a.exerciseFor(id).isCustom ? null : id;
  });

  /** Karte öffnen, falls es zu der Übung etwas zu zeigen gibt und sie nach dem Laden noch dran ist. */
  async function openDue(id: number) {
    try {
      const { hasGuide } = await import('../lib/guideContent');
      if (due.value !== id || !hasGuide(app().exerciseFor(id))) return;
      // "Einheit gestartet" läge sonst über dem Namen der Übung. Fehler, Rekorde und "Rückgängig" bleiben stehen.
      const ui = useUiStore();
      for (const x of ui.toasts) if (!x.action && (x.tone === 'info' || x.tone === 'success')) ui.dismiss(x.id);
      app().openExerciseInfo(id, 'guide');
    } catch { /* offline und noch nicht im Speicher: dann ohne Karte */ }
  }

  return { on, seen, blocks, due, hydrate, setOn, markSeen, blocksChanged, openDue, clear };
});
