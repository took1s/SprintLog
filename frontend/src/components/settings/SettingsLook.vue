<script setup lang="ts">
// Einstellungen > Aussehen: vier Modi, eingeklappt die anderen Themes, App-Icon, was auf dem Startbildschirm steht.
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { APP_ICON_CHOICES, appIconChoice, appIconNative, resolveAppIcon, setAppIcon, type AppIconChoice } from '@/lib/appIcon';
import { isNative } from '@/lib/native';
import type { SkyMode } from '@/lib/sky';
import { activeScheme, appearance, inSeason, isSky, OTHER_THEMES, SCHEMES, setScheme, setSkyMode, setTheme, skyModeOf, THEME_SWATCHES } from '@/lib/theme';
import { useAppStore } from '@/stores/app';
import AppIcon from '@/components/AppIcon.vue';

const { settings } = storeToRefs(useAppStore());
const SKY_MODES: readonly SkyMode[] = ['auto', 'day', 'night', 'red'];
/** Aufgeklappt, wenn gerade eines davon aktiv ist - sonst fände man die eigene Wahl nicht. */
const otherThemes = ref(!isSky(appearance.value.theme));

const ICON_SRC = { default: '/brand/icon.svg', halloween: '/brand/icon-halloween.svg' } as const;
const iconPreview = (c: AppIconChoice) => ICON_SRC[resolveAppIcon(c)];
const iconHint = computed(() => {
  if (isNative()) return appIconNative.value ? t('appearance.icon.nativeHint') : t('appearance.icon.unsupported');
  return t('appearance.icon.webHint');
});
</script>

<template>
  <section class="set-group">
    <div class="grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('appearance.look')">
      <button v-for="m in SKY_MODES" :key="m" type="button" role="radio" class="set-card" :aria-checked="skyModeOf(appearance) === m" :data-sky-option="m" @click="setSkyMode(m)">
        <span class="sky-swatch" :data-mode="m" aria-hidden="true"></span>
        <span class="set-card-name">{{ t(`appearance.modes.${m}.name`) }}</span>
        <span class="set-card-hint">{{ t(`appearance.modes.${m}.description`) }}</span>
      </button>
    </div>
    <p class="set-note" data-test="picture-note">{{ t('appearance.pictureNote') }}</p>

    <div class="set-rows mt-4">
      <button type="button" class="set-row" :aria-expanded="otherThemes" data-test="other-themes" @click="otherThemes = !otherThemes">
        <span class="min-w-0 flex-1"><span class="set-label">{{ t('appearance.other') }}</span><span class="set-hint">{{ isSky(appearance.theme) ? t('appearance.otherHint') : t(`appearance.themes.${appearance.theme}.name`) }}</span></span>
        <AppIcon name="forward" class="set-chevron transition-transform duration-200" :class="{ 'rotate-90': otherThemes }" />
      </button>
    </div>
    <template v-if="otherThemes">
      <!-- Hell/Dunkel gehört zu den anderen Themes; mit Himmel bestimmt es der Modus -->
      <div v-if="!isSky(appearance.theme)" class="set-seg mt-4" role="radiogroup" :aria-label="t('appearance.scheme')">
        <button v-for="scheme in SCHEMES" :key="scheme" type="button" role="radio" :aria-checked="appearance.scheme === scheme" @click="setScheme(scheme)">{{ t(`appearance.schemes.${scheme}`) }}</button>
      </div>
      <div class="mt-4 grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('appearance.theme')">
        <button v-for="name in OTHER_THEMES" :key="name" type="button" role="radio" class="set-card" :aria-checked="appearance.theme === name" :data-theme-option="name" @click="setTheme(name)">
          <!-- Miniatur in den echten Farben des Themes (aktuelles Schema) -->
          <span class="flex h-14 items-end gap-1.5 rounded-xl p-2" :style="{ background: THEME_SWATCHES[name][activeScheme][0] }" aria-hidden="true">
            <span class="h-8 flex-1 rounded-md" :style="{ background: THEME_SWATCHES[name][activeScheme][1] }"></span>
            <span class="h-8 w-8 rounded-md" :style="{ background: THEME_SWATCHES[name][activeScheme][2] }"></span>
          </span>
          <span class="set-card-name">{{ t(`appearance.themes.${name}.name`) }}
            <span v-if="inSeason(name)" class="rounded-full bg-accent/15 px-1.5 py-0.5 text-micro font-black caps text-accent tracking-label">{{ t('appearance.season') }}</span>
          </span>
          <span class="set-card-hint">{{ t(`appearance.themes.${name}.description`) }}</span>
        </button>
      </div>
    </template>
  </section>

  <section class="set-group">
    <h3 class="set-title">{{ t('settings.homeScreen') }}</h3>
    <div class="set-rows">
      <label v-for="key in (['motivation', 'showProtein'] as const)" :key="key" class="set-row" :data-setting="key">
        <span class="set-label flex-1">{{ t(`settings.toggles.${key}`) }}</span>
        <input v-model="settings[key]" type="checkbox" class="set-switch">
      </label>
    </div>
  </section>

  <section class="set-group">
    <h3 class="set-title">{{ t('appearance.icon.title') }}</h3>
    <div class="grid grid-cols-3 gap-2" role="radiogroup" :aria-label="t('appearance.icon.title')">
      <button v-for="c in APP_ICON_CHOICES" :key="c" type="button" role="radio" class="set-card is-icon" :aria-checked="appIconChoice === c" :data-icon-option="c" @click="void setAppIcon(c)">
        <!-- Vorschau: so sieht das Symbol auf dem Home-Bildschirm aus (bei "Automatisch": das gerade gültige) -->
        <img :src="iconPreview(c)" alt="" width="48" height="48" class="h-12 w-12 rounded-[0.8rem] shadow-sm" aria-hidden="true">
        <span class="set-card-name">{{ t(`appearance.icon.${c}`) }}</span>
      </button>
    </div>
    <p class="set-note" data-test="icon-hint">{{ iconHint }}</p>
  </section>
</template>
