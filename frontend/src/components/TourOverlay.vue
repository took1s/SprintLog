<script setup lang="ts">
// Rundgang mit dem Coach: dunkelt alles ab, lässt die echte Taste frei und erklärt sie in einem Satz.
// Während des Rundgangs ist die Oberfläche dahinter nicht bedienbar - "Beenden" ist auf jedem Schritt da.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAiStore } from '@/stores/ai';
import { useTourStore } from '@/stores/tour';
import { TOUR, bubbleBelow, inView, type Box } from '@/lib/tour';
import AppIcon from '@/components/AppIcon.vue';

const tour = useTourStore();
const { index, last, open, step } = storeToRefs(tour);

/** Ohne eingerichteten KI-Coach fehlt seine Taste - dann geht es im letzten Schritt nur um die Daten. */
const ai = useAiStore();
const solo = computed(() => step.value.id === 'progress' && !ai.enabled);

const PAD = 6;
const box = ref<Box | null>(null);
const below = ref(true);
const title = ref<HTMLElement | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;
let shownStep = '';
let scrolls = 0; // begrenzt: eine Taste, die nie ganz ins Bild passt, darf nicht endlos springen

function target(): HTMLElement | null {
  for (const selector of step.value.targets) {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) if (el.getClientRects().length) return el;
  }
  return null;
}

/** Bereiche laden nach und Blöcke verschieben sich: Lage regelmäßig nachmessen statt einmal zu raten. */
function measure() {
  const el = target();
  if (!el) { box.value = null; return; }
  const first = shownStep !== step.value.id;
  if (first) { shownStep = step.value.id; scrolls = 0; }
  if (first || (scrolls < 10 && !inView(el.getBoundingClientRect(), window.innerHeight))) {
    scrolls++;
    el.scrollIntoView({ block: 'center' });
  }
  const r = el.getBoundingClientRect();
  const nextBox = { top: r.top - PAD, left: r.left - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD };
  const old = box.value;
  if (!old || old.top !== nextBox.top || old.left !== nextBox.left || old.width !== nextBox.width || old.height !== nextBox.height) box.value = nextBox;
  below.value = bubbleBelow(nextBox, window.innerHeight);
}

function stop() { if (timer) clearInterval(timer); timer = null; }
watch([open, index], () => {
  stop();
  if (!open.value) { box.value = null; return; }
  shownStep = '';
  void nextTick(() => { measure(); title.value?.focus({ preventScroll: true }); });
  timer = setInterval(measure, 120);
}, { immediate: true });
onBeforeUnmount(stop);
</script>

<template>
  <transition name="fade">
      <div v-if="open" class="fixed inset-0 z-[85]" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" data-test="tour" :data-step="step.id" @keydown.esc.stop="tour.finish()">
          <div v-if="box" class="tour-spot" data-test="tour-spot" :style="{ top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` }"></div>
          <div v-else class="absolute inset-0 bg-ink/80"></div>

          <div class="absolute inset-x-0 flex justify-center px-4"
               :style="box ? (below ? { top: `${box.top + box.height + 14}px` } : { bottom: `calc(100% - ${box.top - 14}px)` }) : { top: '30%' }">
              <div class="tour-bubble w-full max-w-sm rounded-3xl p-5">
                  <div class="flex items-start gap-3">
                      <span class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent text-on-accent" aria-hidden="true"><AppIcon name="coach" class="h-5 w-5" /></span>
                      <div class="min-w-0" aria-live="polite">
                          <p class="text-tiny text-slate-400">{{ t('tour.count', { n: index + 1, total: TOUR.length }) }}</p>
                          <h2 id="tour-title" ref="title" tabindex="-1" class="text-base font-bold leading-snug text-white outline-none">{{ solo ? t('tour.progressSoloTitle') : t(`tour.${step.id}.title`) }}</h2>
                          <p id="tour-text" class="mt-1 text-sm leading-relaxed text-slate-300">{{ solo ? t('tour.progressSolo') : t(`tour.${step.id}.text`) }}</p>
                      </div>
                  </div>
                  <div class="mt-4 flex items-center gap-2">
                      <button v-if="!last" type="button" class="-ml-2 min-h-[2.75rem] px-2 text-sm font-bold text-slate-400" data-test="tour-finish" @click="tour.finish()">{{ t('tour.finish') }}</button>
                      <span class="flex-1"></span>
                      <button v-if="index > 0" type="button" class="btn-ghost min-h-[2.75rem] rounded-xl px-4 text-sm font-bold" data-test="tour-back" @click="tour.back()">{{ t('tour.back') }}</button>
                      <button type="button" class="btn-primary min-h-[2.75rem] rounded-xl px-5 text-sm font-bold" data-test="tour-next" @click="tour.next()">{{ last ? t('tour.finish') : t('tour.next') }}</button>
                  </div>
              </div>
          </div>
      </div>
  </transition>
</template>
