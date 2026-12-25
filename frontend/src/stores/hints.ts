// Ein Satz vom Coach beim ersten Öffnen eines Bereichs - nur für neue Konten, jeder Hinweis genau einmal.
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { readJson, userKeys, writeJson } from '../lib/storage';
import { useAppStore } from './app';

export type HintId = 'field' | 'plan' | 'data';

export const useHintsStore = defineStore('hints', () => {
  /** null = Konto von früher: keine Hinweise. */
  const seen = ref<HintId[] | null>(null);
  const key = () => { const u = useAppStore().user; return u ? userKeys(u.userId).hints : null; };

  function hydrate() { const k = key(); seen.value = k ? readJson<HintId[] | null>(k, null) : null; }
  const visible = (id: HintId) => seen.value !== null && !seen.value.includes(id);
  function dismiss(id: HintId) {
    if (!visible(id)) return;
    seen.value = [...seen.value!, id];
    const k = key();
    if (k) writeJson(k, seen.value);
  }
  function clear() { seen.value = null; }

  return { seen, hydrate, visible, dismiss, clear };
});
