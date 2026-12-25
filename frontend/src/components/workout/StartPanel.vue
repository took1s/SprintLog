<script setup lang="ts">
// «Главная» - что делать сегодня: неделя, карточка дня (вердикт тренера + главная кнопка), дела на сегодня
// (доп. тренировка, рутины, белок, тесты, часы), затем обзор (недельный отчёт, восстановление).
// Одна главная кнопка - всё остальное ниже по важности. Запись подходов живёт во вкладке «Тренировка».
import { t } from '@/i18n';
import HalloweenSpider from '@/components/decor/HalloweenSpider.vue';
import { appearance } from '@/lib/theme';
import RecoveryCard from '@/components/RecoveryCard.vue';
import RoutinesToday from '@/components/RoutinesToday.vue';
import PlannedToday from '@/components/PlannedToday.vue';
import WeekStrip from '@/components/WeekStrip.vue';
import WeekReportCard from '@/components/WeekReportCard.vue';
import TodayHero from './TodayHero.vue';
import TodayTodo from './TodayTodo.vue';
</script>

<template>
  <section class="stagger start-panel relative mb-6" :class="{ 'hw-card': appearance.theme === 'halloween', 'st-card': appearance.theme === 'striker' }" data-test="start-panel">
      <HalloweenSpider v-if="appearance.theme === 'halloween'" />
      <h2 class="sr-only">{{ t('start.title') }}</h2>
      <WeekStrip />
      <TodayHero />
      <div>
          <p class="section-label mt-6">{{ t('start.todayList') }}</p>
          <PlannedToday />
          <RoutinesToday />
          <TodayTodo />
      </div>
      <div>
          <WeekReportCard />
          <RecoveryCard />
      </div>
  </section>
</template>
