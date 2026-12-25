<script setup lang="ts">
// Lädt den Himmel nach und fängt seine Fehler ab: Geht dort etwas schief (oder fehlt der Chunk offline), bleibt der
// schlichte Verlauf stehen und «Главная» funktioniert weiter - die Deko darf nie den Start einer Einheit verhindern.
import { defineAsyncComponent, onErrorCaptured, ref } from 'vue';
import type { SkyMode } from '@/lib/sky';

defineProps<{ mode: SkyMode }>();
const failed = ref(false);
const SkyScene = defineAsyncComponent({ loader: () => import('./SkyScene.vue'), onError: (_e, _retry, fail) => { failed.value = true; fail(); } });
onErrorCaptured(() => { failed.value = true; return false; });
</script>

<template>
  <SkyScene v-if="!failed" :mode="mode" />
</template>
