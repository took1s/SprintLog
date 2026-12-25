<script setup lang="ts">
// Kopf mit großem Titel des Bereichs (wie iOS) und eine schwebende Tab-Leiste unten, wo der Daumen ist.
// Die Leiste lässt sich wie bisher halten und durchziehen (lib/scrub.ts); beim Tippen in ein Feld blendet sie sich aus,
// damit sie nicht über der Tastatur klebt.
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { storeToRefs } from 'pinia';
import { intlLocale, t } from '@/i18n';
import { useAppStore } from '@/stores/app';
import { useAiStore } from '@/stores/ai';
import { tap } from '@/lib/native';
import { useScrub } from '@/lib/scrub';
import { appearance, isSky } from '@/lib/theme';
import AppIcon from '@/components/AppIcon.vue';

const app = useAppStore();
const ai = useAiStore();
onMounted(() => { if (!ai.status) void ai.loadStatus(); });
const { clockDate, online, sessionActive, shownUnsent, syncState, syncing, tab } = storeToRefs(app);
const { openSettings, syncAll } = app;

// Reihenfolge = Position des gleitenden Markers
const TABS = [
  { key: 'Home', label: 'nav.home', icon: 'home' }, { key: 'Training', label: 'nav.training', icon: 'gym' },
  { key: 'Plan', label: 'nav.plan', icon: 'plan' }, { key: 'Data', label: 'nav.data', icon: 'data' },
] as const;
const index = computed(() => Math.max(0, TABS.findIndex((x) => x.key === tab.value)));
const title = computed(() => t(TABS[index.value]!.label));
/** «Главная» hat ihre Überschrift auf dem Himmel (TodayHero) - im Kopf steht dort nur das Datum. */
const home = computed(() => tab.value === 'Home');
/** «Тренировка» vor dem Start: die Einheit ist die Überschrift (TrainingStart), der Bereich steht klein darüber. */
const small = computed(() => home.value || (tab.value === 'Training' && !sessionActive.value));
const dateLabel = computed(() => clockDate.value.toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long' }));
/** Über dem dunklen Boden von «Главная» ist auch die Leiste dunkel. */
const barTheme = computed(() => (home.value && isSky(appearance.value.theme) ? { 'data-theme': appearance.value.theme, 'data-scheme': 'dark' } : {}));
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
  <header class="app-header" :class="{ 'is-home': small }">
      <p v-if="home" class="today-date" data-test="app-title"><span data-test="today-date">{{ dateLabel }}</span></p>
      <p v-else-if="small" class="today-date" data-test="app-title"><span>{{ title }}</span></p>
      <h1 v-else class="app-title display" :class="{ 'is-long': title.length > 7 }" data-test="app-title">{{ title }}</h1>
      <div class="flex flex-shrink-0 items-center gap-2">
          <!-- Synchron: ein ruhiger Punkt. Offen/offline/Fehler: Text unter dem Titel, damit dieser ganz lesbar bleibt - Antippen sendet sofort. -->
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
              <AppIcon name="coach" class="h-[22px] w-[22px]" />
          </button>
          <button type="button" class="header-btn" :aria-label="t('nav.settings')" @click="openSettings">
              <AppIcon name="settings" class="h-[22px] w-[22px]" />
          </button>
      </div>
  </header>

  <nav class="tabbar-wrap" v-bind="barTheme" :class="{ 'is-hidden': typing }" :aria-label="t('nav.main')">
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
