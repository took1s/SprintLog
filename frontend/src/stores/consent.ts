// Einwilligungen (DSGVO): Speichern von Gesundheitsdaten und - getrennt und freiwillig - Weitergabe an die KI.
//
// - Nachweis liegt im Konto (Fassung + Zeitpunkt), hier nur eine Kopie für offline.
// - Gesundheit: Zustimmung gilt sofort lokal und wird nachgereicht. Gefragt wird nur, wenn der Server sicher "nein" sagt -
//   ohne Netz oder bei älterem Server nie, und nie mitten in einer Einheit.
// - KI erlauben geht nur online (vorher darf nichts gesendet werden). Widerrufen geht auch offline: sofort gesperrt,
//   der Server erfährt es später.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { isApiError } from '../lib/api';
import { isTemporaryError } from '../lib/clientSync';
import { readJson, userKeys, writeJson } from '../lib/storage';
import type { LegalDocId } from '../legal';
import { CONSENT_VERSION } from '../legal/version';
import { useAppStore } from './app';

export interface ConsentInfo { version: string; grantedAt: string }
interface Consents { health: ConsentInfo | null; ai: ConsentInfo | null }
interface Stored extends Consents { known: boolean; pendingHealth: boolean; pendingAiOff: boolean }
const EMPTY = (): Stored => ({ health: null, ai: null, known: false, pendingHealth: false, pendingAiOff: false });

export const useConsentStore = defineStore('consent', () => {
  const app = () => useAppStore();
  const keys = () => (app().user ? userKeys(app().user!.userId) : null);

  const state = ref<Stored>(EMPTY());
  /** Zählt lokale Änderungen: eine Antwort, die vorher unterwegs war, darf sie nicht überschreiben. */
  let revision = 0;

  /** Offenes Rechtsdokument (auch vor der Anmeldung). */
  const doc = ref<LegalDocId | null>(null);

  const current = (c: ConsentInfo | null) => c?.version === CONSENT_VERSION;
  const aiGranted = computed(() => current(state.value.ai) && !state.value.pendingAiOff);
  /** Zustimmung oder Widerruf wartet noch auf den Server. */
  const pending = computed((): boolean => state.value.pendingHealth || state.value.pendingAiOff);
  const healthMissing = computed(() => state.value.known && !current(state.value.health) && !state.value.pendingHealth);
  const askHealth = computed((): boolean => healthMissing.value && !app().sessionActive && !app().settingsOpen && !app().recoveryCodes);

  const persist = () => { const k = keys(); if (k) writeJson(k.consents, state.value); };

  function hydrate() {
    const k = keys();
    if (k) state.value = { ...EMPTY(), ...readJson<Partial<Stored>>(k.consents, {}) };
  }

  /** true = der Stand kommt vom Server (oder wurde inzwischen hier geändert). */
  async function request(run: () => Promise<Consents>, change: Partial<Stored> = {}): Promise<boolean> {
    const before = revision;
    const user = app().user?.userId;
    const fresh = await run();
    if (user !== app().user?.userId) return false;
    if (before === revision) {
      state.value = { ...state.value, ...change, health: fresh.health ?? null, ai: fresh.ai ?? null, known: true };
      persist();
    }
    return true;
  }
  const put = (kind: 'health' | 'ai', granted: boolean): Promise<Consents> => app().api().put<Consents>(`/api/profile/consents/${kind}`, { version: CONSENT_VERSION, granted });

  async function load() {
    if (!keys()) return;
    await pushPending();
    try { await request(() => app().api().get<Consents>('/api/profile/consents')); } catch { /* offline: lokale Kopie gilt */ }
  }

  async function pushPending() {
    if (!keys() || !app().online) return;
    const send = async (kind: 'health' | 'ai', granted: boolean, done: Partial<Stored>) => {
      const before = revision;
      try { await request(() => put(kind, granted), done); } catch (e) {
        // Funkloch: später noch einmal. Abgelehnt: nicht ewig wiederholen - load() holt danach den echten Stand.
        if (before !== revision || !isApiError(e) || e.isNetwork || isTemporaryError(e) || e.isAuth) return;
        state.value = { ...state.value, ...done };
        persist();
      }
    };
    if (state.value.pendingHealth) await send('health', true, { pendingHealth: false });
    if (state.value.pendingAiOff) await send('ai', false, { pendingAiOff: false });
  }

  function grantHealth() {
    revision += 1;
    state.value = { ...state.value, health: { version: CONSENT_VERSION, grantedAt: new Date().toISOString() }, pendingHealth: true };
    persist();
    void pushPending();
  }

  // ---------- KI ----------

  const ai = ref({ open: false, busy: false, failed: false });
  let answer: ((ok: boolean) => void) | null = null;
  let asking: Promise<boolean> | null = null;

  /** Vor jeder KI-Anfrage. silent = im Hintergrund: nicht fragen, dann eben nicht. */
  async function ensureAi({ silent = false } = {}): Promise<boolean> {
    if (aiGranted.value) return true;
    if (silent) return false;
    if (asking) return asking;
    asking = (async () => {
      if (state.value.pendingAiOff) await pushPending();
      else {
        // Vielleicht auf einem anderen Gerät schon erlaubt
        try { await request(() => app().api().get<Consents>('/api/profile/consents')); } catch { /* dann fragen */ }
        if (aiGranted.value) return true;
      }
      ai.value = { open: true, busy: false, failed: false };
      return new Promise<boolean>((resolve) => { answer = resolve; });
    })().finally(() => { asking = null; });
    return asking;
  }

  function close(ok: boolean) {
    ai.value = { open: false, busy: false, failed: false };
    answer?.(ok);
    answer = null;
  }

  async function grantAi() {
    if (ai.value.busy) return;
    ai.value = { ...ai.value, busy: true, failed: false };
    revision += 1;
    try {
      await request(() => put('ai', true), { pendingAiOff: false });
      close(aiGranted.value);
    } catch {
      ai.value = { ...ai.value, busy: false, failed: true };
    }
  }
  const declineAi = () => close(false);

  async function withdrawAi() {
    revision += 1;
    state.value = { ...state.value, ai: null, pendingAiOff: true };
    persist();
    await pushPending();
  }

  /** Server hat abgelehnt (auf einem anderen Gerät widerrufen): beim nächsten Mal wieder fragen. */
  function aiRejected() {
    revision += 1;
    state.value = { ...state.value, ai: null };
    persist();
  }

  function clear() {
    revision += 1;
    if (ai.value.open) close(false);
    state.value = EMPTY();
  }

  return { state, doc, pending, aiGranted, askHealth, ai, hydrate, load, pushPending, grantHealth, ensureAi, grantAi, declineAi, withdrawAi, aiRejected, clear };
});
