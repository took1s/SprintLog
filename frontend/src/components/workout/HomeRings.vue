<script setup lang="ts">
// Drei Ringe unter der Hauptaktion: Routinen (Durchgänge heute), Eiweiß, Bereitschaft. Nur Anzeige und Abkürzung:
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

interface Ring { id: 'routines' | 'protein' | 'readiness'; label: string; value: string; unit?: string; part: number; aria: string; run: () => void }

const rings = computed<Ring[]>(() => {
  const out: Ring[] = [];
  if (forToday.value.length) {
    const total = forToday.value.reduce((n, r) => n + r.timesPerDay, 0);
    const done = forToday.value.reduce((n, r) => n + Math.min(r.timesPerDay, routines.progressOf(r).countToday), 0);
    const open = forToday.value.find((r) => !routines.progressOf(r).doneToday) ?? forToday.value[0]!;
    const label = t('routines.title');
    out.push({
      id: 'routines', label, value: `${done}/${total}`, part: done / total, aria: `${label}: ${done}/${total}`,
      // Wie beim Antippen einer Erinnerung: zur Routine scrollen und sie aufklappen
      run: () => { reminders.focus = { kind: 'routine', target: open.clientId, at: Date.now() }; },
    });
  }
  if (showProtein.value) {
    const { today, target } = protein.value;
    const label = t('body.protein');
    out.push({
      id: 'protein', label: t('start.rings.protein'), value: String(today), unit: t('units.g'), part: target ? today / target.goal : 0,
      aria: `${label}: ${today}${target ? ` / ${target.goal}` : ''} ${t('units.g')}`,
      run: () => { app.tab = 'Data'; app.dataTab = 'athlete'; },
    });
  }
  const ready = app.readinessToday;
  const label = t('wellness.readiness');
  out.push({
    id: 'readiness', label, value: ready == null ? '–' : String(ready), part: (ready ?? 0) / 100,
    aria: ready == null ? `${label}: ${t('start.rings.checkIn')}` : `${label}: ${ready} %`,
    // Wie die Check-in-Erinnerung: Eingabe im Plan öffnen
    run: () => { app.tab = 'Plan'; app.openCheckIn(); },
  });
  return out;
});

const LENGTH = 2 * Math.PI * 31;
const offset = (part: number) => LENGTH * (1 - Math.min(1, Math.max(0, part)));
</script>

<template>
  <div class="home-rings" data-test="home-rings">
      <button v-for="r in rings" :key="r.id" type="button" class="home-ring" :aria-label="r.aria" :data-ring="r.id" @click="r.run()">
          <span class="home-ring-dial" aria-hidden="true">
              <svg viewBox="0 0 70 70"><circle cx="35" cy="35" r="31" class="home-ring-track" /><circle v-if="r.part > 0" cx="35" cy="35" r="31" class="home-ring-fill" :style="{ strokeDasharray: LENGTH, strokeDashoffset: offset(r.part) }" /></svg>
              <b class="home-ring-value" :class="{ 'is-long': (r.value + (r.unit ?? '')).length > 4 }">{{ r.value }}<small v-if="r.unit">{{ r.unit }}</small></b>
          </span>
          <span class="home-ring-label">{{ r.label }}</span>
      </button>
  </div>
</template>
