<script setup lang="ts">
// Feste Glasleisten: oben der Name des Bereichs mit Coach und Einstellungen, unten die vier Bereiche, wo der Daumen ist.
// Die Leiste lässt sich wie bisher halten und durchziehen (lib/scrub.ts); beim Tippen in ein Feld blendet sie sich aus,
// damit sie nicht über der Tastatur klebt.
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAppStore } from '@/stores/app';
import { useAiStore } from '@/stores/ai';
import { tap } from '@/lib/native';
import { useScrub } from '@/lib/scrub';
import { appearance, isSky } from '@/lib/theme';
import AppIcon from '@/components/AppIcon.vue';

const app = useAppStore();
const ai = useAiStore();
onMounted(() => { if (!ai.status) void ai.loadStatus(); });
const { online, sessionActive, shownUnsent, syncState, syncing, tab } = storeToRefs(app);
const { openSettings, syncAll } = app;

// Reihenfolge = Position des gleitenden Markers
const TABS = [
  { key: 'Home', label: 'nav.home', icon: 'home' }, { key: 'Training', label: 'nav.training', icon: 'gym' },
  { key: 'Plan', label: 'nav.plan', icon: 'plan' }, { key: 'Data', label: 'nav.data', icon: 'data' },
] as const;
const index = computed(() => Math.max(0, TABS.findIndex((x) => x.key === tab.value)));
const title = computed(() => t(TABS[index.value]!.label));
/** «Главная» hat ihre Überschrift auf dem Bild (TodayHero) - im Kopf steht dort der Name der App, das Datum in der Woche. */
const home = computed(() => tab.value === 'Home');
/** «Тренировка» vor dem Start: die Einheit ist die Überschrift (TrainingStart), der Name im Kopf ist dann keine zweite. */
const small = computed(() => home.value || (tab.value === 'Training' && !sessionActive.value));
/** Über dem Bild ist das Glas klarer - nur solange dort nichts als das Bild liegt, sonst wäre der Name schlecht lesbar. */
const overPicture = ref(false);
function checkPicture() {
  const text = home.value && isSky(appearance.value.theme) ? document.querySelector('.home-text') : null;
  overPicture.value = !!text && !!header.value && text.getBoundingClientRect().top > header.value.offsetHeight;
}
const header = useTemplateRef<HTMLElement>('header');
onMounted(() => { checkPicture(); window.addEventListener('scroll', checkPicture, { passive: true }); window.addEventListener('resize', checkPicture); });
onBeforeUnmount(() => { window.removeEventListener('scroll', checkPicture); window.removeEventListener('resize', checkPicture); });
watch([tab, () => appearance.value.theme], checkPicture, { flush: 'post' });
function select(key: (typeof TABS)[number]['key']) {
  if (tab.value === key) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // erneut antippen = nach oben (wie iOS)
  tap();
  tab.value = key;
}

// Halten oder seitlich ziehen: Marker folgt dem Finger, Loslassen wählt
const bar = useTemplateRef<HTMLElement>('bar');
const scrub = useScrub(bar, { count: () => TABS.length, current: () => index.value, select: (i) => { tab.value = TABS[i]!.key; } });
const shown = computed(() => (scrub.dragging.value ? scrub.hover.value : index.value));
const markerStyle = computed(() => ({
  transform: scrub.dragging.value ? `translate3d(${scrub.offset.value}px, 0, 0)` : `translate3d(${index.value * 100}%, 0, 0)`,
}));

// Tastatur offen (Suche im Katalog o. Ä.): Leiste ausblenden
const typing = ref(false);
const isField = (el: EventTarget | null) => el instanceof HTMLElement && (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select') || el.isContentEditable);
const onFocusIn = (e: FocusEvent) => { typing.value = isField(e.target); };
const onFocusOut = (e: FocusEvent) => { if (!isField(e.relatedTarget)) typing.value = false; };
onMounted(() => { document.addEventListener('focusin', onFocusIn); document.addEventListener('focusout', onFocusOut); });
onBeforeUnmount(() => { document.removeEventListener('focusin', onFocusIn); document.removeEventListener('focusout', onFocusOut); });
</script>

<template>
  <header ref="header" class="app-header bar-glass" :class="{ 'is-over': overPicture, 'has-status': syncState.tone !== 'green' }">
    <div class="app-header-row">
      <component :is="small ? 'p' : 'h1'" class="app-title" data-test="app-title">{{ home ? 'SprintLog' : title }}</component>
      <div class="-mr-2.5 flex flex-shrink-0 items-center">
          <!-- Synchron: ein ruhiger Punkt. Offen/offline/Fehler: Text in der zweiten Zeile unter dem Namen - Antippen sendet sofort. -->
          <component :is="shownUnsent ? 'button' : 'span'" :type="shownUnsent ? 'button' : undefined"
                @click="shownUnsent && !syncing ? syncAll() : undefined"
                class="sync-pill" :class="`is-${syncState.tone}`" data-test="sync-pill"
                :title="shownUnsent ? t('sync.tapToSync') : online ? t('sync.connected') : t('sync.disconnected')"
                :aria-label="shownUnsent ? `${syncState.label} - ${t('sync.tapToSync')}` : undefined">
              <span class="h-1.5 w-1.5 rounded-full bg-current" :class="{ 'animate-pulse': syncing || !online }"></span>
              <span :class="syncState.tone === 'green' ? 'sr-only' : 'sync-text'">{{ syncState.label }}</span>
          </component>
          <!-- Coach: Trillerpfeife - immer erreichbar, auf jedem Bereich; der Name steht für Screenreader im aria-label -->
          <button v-if="ai.enabled" type="button" class="header-btn is-coach" :aria-label="t('ai.open')" :title="t('ai.open')" data-test="coach-ask" @click="ai.openChat()">
              <AppIcon name="coach" class="h-6 w-6" />
          </button>
          <button type="button" class="header-btn" :aria-label="t('nav.settings')" @click="openSettings">
              <AppIcon name="settings" class="h-6 w-6" />
          </button>
      </div>
    </div>
  </header>

  <nav class="tabbar-wrap bar-glass" :class="{ 'is-hidden': typing }" :aria-label="t('nav.main')">
      <div ref="bar" class="tabbar scrub-bar" :class="{ 'is-scrubbing': scrub.dragging.value }" role="tablist" data-test="main-tabs">
          <span class="tab-indicator" :style="markerStyle" aria-hidden="true"></span>
          <button v-for="(x, i) in TABS" :key="x.key" type="button" role="tab" :aria-selected="tab === x.key" @click="select(x.key)"
                  class="tab-btn" :class="{ 'tab-active': shown === i }">
              <AppIcon :name="x.icon" class="tab-icon" />
              <span v-if="x.key === 'Training' && sessionActive" class="tab-live" data-test="tab-live"><span class="sr-only">{{ t('start.running') }}</span></span>
              <span class="tab-label">{{ t(x.label) }}</span>
          </button>
      </div>
  </nav>
</template>
