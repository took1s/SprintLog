<script setup lang="ts">
// «Главная» - что делать сегодня: eine Überschrift auf dem Himmel, eine Hauptaktion, drei Ringe, die Woche.
// Darunter, ohne Platz im ersten Blick: Worte des Trainers, Liste für heute (Zusatz-Einheit, Routinen, Eiweiß, Spiel, Tests, Uhr),
// Wochenbericht und Erholung. Eintragen von Sätzen lebt im Bereich «Тренировка».
import { computed } from 'vue';
import { t } from '@/i18n';
import HalloweenSpider from '@/components/decor/HalloweenSpider.vue';
import { appearance, skyModeOf } from '@/lib/theme';
import RecoveryCard from '@/components/RecoveryCard.vue';
import RoutinesToday from '@/components/RoutinesToday.vue';
import PlannedToday from '@/components/PlannedToday.vue';
import WeekStrip from '@/components/WeekStrip.vue';
import WeekReportCard from '@/components/WeekReportCard.vue';
import { useAppStore } from '@/stores/app';
import CoachNote from './CoachNote.vue';
import HomeRings from './HomeRings.vue';
import SkyBoundary from '@/components/decor/SkyBoundary.vue';
import TodayHero from './TodayHero.vue';
import TodayTodo from './TodayTodo.vue';

// Neuling: Ringe, Woche und Berichte erst, wenn es etwas zu zeigen gibt
const app = useAppStore();
const sky = computed(() => skyModeOf(appearance.value));
</script>

<template>
  <section class="start-panel relative mb-6" :class="{ 'hw-card': appearance.theme === 'halloween', 'st-card': appearance.theme === 'striker' }" data-test="start-panel">
      <HalloweenSpider v-if="appearance.theme === 'halloween'" />
      <TodayHero>
          <template #backdrop><SkyBoundary v-if="sky" :mode="sky" /></template>
          <template #default="{ verdict }">
              <template v-if="!app.newcomer">
                  <HomeRings />
                  <WeekStrip />
                  <CoachNote :verdict="verdict" />
              </template>
              <div class="today-list">
                  <h2 class="section-label mt-6">{{ t('start.todayList') }}</h2>
                  <PlannedToday />
                  <RoutinesToday />
                  <TodayTodo />
              </div>
              <WeekReportCard v-if="!app.newcomer" />
              <RecoveryCard />
          </template>
      </TodayHero>
  </section>
</template>
