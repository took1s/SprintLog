<script setup lang="ts">
// Bild hinter dem Kopfbereich einer Seite («Главная», «Тренировка»). Welche Datei gilt (Tag, Nacht, bei «Красная луна» die
// Nacht in Rot), entscheidet allein app.css über data-picture und data-theme/data-scheme. Reine Deko: keine Daten, keine
// Tipps. Fehlt die Datei, bleibt der Grundton des Themes stehen, auf dem der Text genauso lesbar ist.
import { onBeforeUnmount, onMounted } from 'vue';
import { pictures, type PictureName } from '@/lib/picture';

defineProps<{ name: PictureName }>();
// Die Kopfleiste ist über einem Bild klarer (AppHeader)
onMounted(() => { pictures.value++; });
onBeforeUnmount(() => { pictures.value--; });
</script>

<template>
  <div class="page-pic" :data-picture="name" aria-hidden="true" data-test="page-picture"></div>
</template>
