<script setup lang="ts">
// Drei Zahlen unter der Woche: Routinen (Durchgänge heute), Eiweiß, Bereitschaft. Nur Anzeige und Abkürzung:
// abgehakt und eingetragen wird dort, wo es bisher auch ging - ein versehentlicher Tipp ändert keine Daten.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { t } from '@/i18n';
import { useAppStore } from '@/stores/app';
import { useAthleteStore } from '@/stores/athlete';
import { useRoutinesStore } from '@/stores/routines';
import { useRemindersStore } from '@/stores/reminders';
import { useProteinVisible } from '@/stores/proteinVisible';

const app = useAppStore();
const routines = useRoutinesStore();
const reminders = useRemindersStore();
const { forToday } = storeToRefs(routines);
const { protein } = storeToRefs(useAthleteStore());
const showProtein = useProteinVisible();

interface Stat { id: 'routines' | 'protein' | 'readiness'; label: string; value: string; unit?: string; aria: string; run: () => void }

const stats = computed<Stat[]>(() => {
  const out: Stat[] = [];
  if (forToday.value.length) {
    const total = forToday.value.reduce((n, r) => n + r.timesPerDay, 0);
    const done = forToday.value.reduce((n, r) => n + Math.min(r.timesPerDay, routines.progressOf(r).countToday), 0);
    const open = forToday.value.find((r) => !routines.progressOf(r).doneToday) ?? forToday.value[0]!;
    const label = t('routines.title');
    out.push({
      id: 'routines', label, value: `${done}/${total}`, aria: `${label}: ${done}/${total}`,
      // Wie beim Antippen einer Erinnerung: zur Routine scrollen und sie aufklappen
      run: () => { reminders.focus = { kind: 'routine', target: open.clientId, at: Date.now() }; },
    });
  }
  if (showProtein.value) {
    const { today, target } = protein.value;
    const label = t('body.protein');
    out.push({
      id: 'protein', label: t('start.rings.protein'), value: String(today), unit: `${target ? `/${target.goal} ` : ''}${t('units.g')}`,
      aria: `${label}: ${today}${target ? ` / ${target.goal}` : ''} ${t('units.g')}`,
      run: () => { app.tab = 'Data'; app.dataPage = 'body'; },
    });
  }
  const ready = app.readinessToday;
  const label = t('wellness.readiness');
  out.push({
    id: 'readiness', label, value: ready == null ? '–' : String(ready), unit: ready == null ? undefined : '%',
    aria: ready == null ? `${label}: ${t('start.rings.checkIn')}` : `${label}: ${ready} %`,
    // Wie die Check-in-Erinnerung: Eingabe im Plan öffnen
    run: () => { app.tab = 'Plan'; app.openCheckIn(); },
  });
  return out;
});
</script>

<template>
  <div class="home-numbers" data-test="home-numbers">
      <button v-for="s in stats" :key="s.id" type="button" class="home-number" :aria-label="s.aria" :data-number="s.id" @click="s.run()">
          <span class="home-number-value" aria-hidden="true"><b>{{ s.value }}</b><small v-if="s.unit">{{ s.unit }}</small></span>
          <span class="home-number-label">{{ s.label }}</span>
      </button>
  </div>
</template>
