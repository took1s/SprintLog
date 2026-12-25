<script setup lang="ts">
// «Главная» - что делать сегодня: Bild, eine Überschrift, eine Hauptaktion, die Woche, drei Zahlen.
// Darunter auf dem Blatt: Worte des Trainers, Liste für heute (Zusatz-Einheit, Routinen, Eiweiß, Spiel, Tests, Uhr),
// Wochenbericht und Erholung. Eintragen von Sätzen lebt im Bereich «Тренировка».
import { t } from '@/i18n';
import HalloweenSpider from '@/components/decor/HalloweenSpider.vue';
import { appearance, isSky } from '@/lib/theme';
import RecoveryCard from '@/components/RecoveryCard.vue';
import RoutinesToday from '@/components/RoutinesToday.vue';
import PlannedToday from '@/components/PlannedToday.vue';
import WeekStrip from '@/components/WeekStrip.vue';
import WeekReportCard from '@/components/WeekReportCard.vue';
import { useAppStore } from '@/stores/app';
import CoachNote from './CoachNote.vue';
import HomeNumbers from './HomeNumbers.vue';
import PagePicture from '@/components/decor/PagePicture.vue';
import TodayHero from './TodayHero.vue';
import TodayTodo from './TodayTodo.vue';

// Neuling: Zahlen, Woche und Berichte erst, wenn es etwas zu zeigen gibt
const app = useAppStore();
</script>

<template>
  <section class="start-panel relative" :class="{ 'hw-card': appearance.theme === 'halloween', 'st-card': appearance.theme === 'striker' }" data-test="start-panel">
      <HalloweenSpider v-if="appearance.theme === 'halloween'" />
      <TodayHero>
          <template #backdrop><PagePicture v-if="isSky(appearance.theme)" name="home" /></template>
          <template v-if="!app.newcomer" #default>
              <WeekStrip />
              <HomeNumbers />
          </template>
          <template #sheet="{ verdict }">
              <CoachNote v-if="!app.newcomer" :verdict="verdict" />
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
