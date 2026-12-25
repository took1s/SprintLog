<script setup lang="ts">
// Datenschutz, Impressum, Konto löschen: dieselben Texte wie auf den öffentlichen Seiten, aber offline und ohne die App zu verlassen.
import { computed, nextTick, ref, watch } from 'vue';
import { t, locale } from '@/i18n';
import { vSheetDrag } from '@/lib/gestures';
import { legalDoc } from '@/legal';
import { useConsentStore } from '@/stores/consent';

const consent = useConsentStore();
const doc = computed(() => (consent.doc ? legalDoc(consent.doc, locale.value) : null));
const close = () => { consent.doc = null; };
const panel = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;
watch(() => consent.doc, (d) => {
  if (d) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const target = d ? null : opener;
  void nextTick(() => (d ? panel.value : target)?.focus({ preventScroll: true }));
}, { immediate: true });
</script>

<template>
  <transition name="sheet">
      <div v-if="doc" class="fixed inset-0 z-[95] flex items-end justify-center bg-ink/80 sm:items-center" @click.self="close">
          <div v-sheet-drag="close" ref="panel" tabindex="-1" class="glass-panel modal-panel flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl outline-none sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="legal-title" data-test="legal">
              <header class="flex items-start justify-between gap-3 px-6 pb-3 pt-6">
                  <h2 id="legal-title" class="display min-w-0 hyphens-auto break-words text-2xl text-white" :lang="locale">{{ doc.title }}</h2>
                  <button type="button" @click="close" class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white" :aria-label="t('common.close')">✕</button>
              </header>
              <div class="flex-1 overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm leading-relaxed text-slate-300">
                  <p v-if="doc.draft" class="rounded-xl border border-orange-400/30 bg-orange-400/10 p-3 font-bold text-orange-300" data-test="legal-draft">{{ doc.draft }}</p>
                  <section v-for="s in doc.sections" :key="s.title" class="mt-6">
                      <h3 class="mb-2 text-base font-bold text-white">{{ s.title }}</h3>
                      <ul v-if="s.list" class="list-disc space-y-1.5 pl-5"><li v-for="x in s.list" :key="x" class="break-words">{{ x }}</li></ul>
                      <p v-for="x in s.text" :key="x" class="mt-2 break-words">{{ x }}</p>
                  </section>
              </div>
          </div>
      </div>
  </transition>
</template>
