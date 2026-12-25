<script setup lang="ts">
// Abschnitt "Athlet" im Daten-Tab - nach Häufigkeit sortiert: täglich (Gewicht, Eiweiß), Verlauf, Schlaf, Leistungstests
// (alle 6-8 Wochen), Uhr & Apple Health (einmal einrichten).
import { storeToRefs } from 'pinia';
import { useAthleteStore } from '@/stores/athlete';
import { useOnboardingStore } from '@/stores/onboarding';
import DailyBodyCard from './DailyBodyCard.vue';
import BodyTrendsCard from './BodyTrendsCard.vue';
import SleepCard from './SleepCard.vue';
import FitnessTestsCard from './FitnessTestsCard.vue';
import WatchCard from './WatchCard.vue';

/** Sprint- und Sprungtests sind auf Fußball geeicht. Eingetragene Ergebnisse bleiben immer sichtbar. */
const { football } = storeToRefs(useOnboardingStore());
const { tests } = storeToRefs(useAthleteStore());
</script>

<template>
  <div class="space-y-4" data-test="athlete-panel">
      <DailyBodyCard />
      <BodyTrendsCard />
      <SleepCard />
      <FitnessTestsCard v-if="football || tests.length" />
      <WatchCard />
  </div>
</template>
