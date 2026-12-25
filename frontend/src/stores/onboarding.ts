// Start für Neulinge: Sportart (im Konto, gilt auf allen Geräten) und die Fragen direkt nach der Registrierung.
//
// Offline-first: die Sportart gilt sofort lokal und wird per PUT nachgereicht (idempotent, die letzte Wahl gewinnt).
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { isApiError } from '../lib/api';
import { isTemporaryError } from '../lib/clientSync';
import { answersFor, firstAnswers, isSport, stepsFor, type OnboardingStep, type Sport } from '../lib/onboarding';
import { readJson, remove, userKeys, writeJson } from '../lib/storage';
import { useAppStore } from './app';
import { useGuideStore } from './guide';
import { useHintsStore } from './hints';
import { useTourStore } from './tour';

interface StoredSport { value: Sport | null; pending: boolean }

/** Vor der Anmeldung im neuen Konto aufrufen: hydrate() öffnet danach die Fragen. */
export function markNewcomer(userId: number) {
  writeJson(userKeys(userId).onboarding, 'pending');
  writeJson(userKeys(userId).hints, []);
}

export const useOnboardingStore = defineStore('onboarding', () => {
  const app = () => useAppStore();
  const keys = () => (app().user ? userKeys(app().user!.userId) : null);

  const sport = ref<Sport | null>(null);
  const pending = ref(false);
  /** Zählt lokale Änderungen: eine Antwort, die vorher unterwegs war, darf sie nicht überschreiben. */
  let revision = 0;
  const football = computed(() => sport.value === null || sport.value === 'football');

  const open = ref(false);
  const step = ref<OnboardingStep>('sport');
  const steps = computed(() => stepsFor(sport.value));

  function persist() { const k = keys(); if (k) writeJson(k.sport, { value: sport.value, pending: pending.value } satisfies StoredSport); }

  function hydrate() {
    const k = keys();
    if (!k) return;
    const s = readJson<Partial<StoredSport>>(k.sport, {});
    sport.value = isSport(s.value) ? s.value : null;
    pending.value = !!s.pending && sport.value !== null;
    open.value = readJson<string | null>(k.onboarding, null) === 'pending';
    step.value = 'sport';
    useHintsStore().hydrate();
    useGuideStore().hydrate();
    if (open.value) app().planBuilder.answers = answersFor(sport.value, firstAnswers());
  }

  async function load() {
    if (!keys()) return;
    if (pending.value) { await pushPending(); return; }
    const before = revision;
    const user = app().user?.userId;
    try {
      const fresh = await app().api().get<{ sport?: string | null }>('/api/profile/athlete');
      if (before !== revision || user !== app().user?.userId) return;
      sport.value = isSport(fresh.sport) ? fresh.sport : null;
      persist();
    } catch { /* offline: lokale Kopie gilt */ }
  }

  async function pushPending() {
    if (!pending.value || !sport.value || !app().online) return;
    const before = revision;
    const user = app().user?.userId;
    let done = true;
    try { await app().api().put('/api/profile/athlete/sport', { sport: sport.value }); } catch (e) {
      // Funkloch oder Server kurz weg: später noch einmal. Abgelehnt: nicht ewig wiederholen.
      if (!isApiError(e) || e.isNetwork || isTemporaryError(e)) done = false;
    }
    if (!done || before !== revision || user !== app().user?.userId) return;
    pending.value = false;
    persist();
  }

  function setSport(value: Sport) {
    if (sport.value === value && !pending.value) return;
    revision += 1;
    sport.value = value;
    pending.value = true;
    persist();
    app().planBuilder.answers = answersFor(value, app().planBuilder.answers);
    void pushPending();
  }

  function go(delta: 1 | -1) {
    const next = steps.value[steps.value.indexOf(step.value) + delta];
    if (next) step.value = next;
  }

  /** Fertig oder übersprungen: nicht noch einmal fragen. */
  function finish() {
    const k = keys();
    if (k) remove(k.onboarding);
    // Nur wer die Frage nach der Erfahrung beantwortet hat (danach kommt der Plan): Überspringen heißt nicht "Anfänger"
    if (open.value && step.value === 'plan' && app().planBuilder.answers.level === 'Beginner') useGuideStore().setOn(true);
    if (open.value) useTourStore().start(); // der Coach zeigt gleich, wo alles ist (abbrechbar, wiederholbar in den Einstellungen)
    open.value = false;
  }

  function clear() {
    revision += 1;
    sport.value = null;
    pending.value = false;
    open.value = false;
    step.value = 'sport';
    useHintsStore().clear();
    useGuideStore().clear();
  }

  return { sport, pending, football, open, step, steps, hydrate, load, pushPending, setSport, go, finish, clear };
});
