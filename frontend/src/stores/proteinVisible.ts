import { computed } from 'vue';
import { useAppStore } from './app';
import { useAthleteStore } from './athlete';

/** Eiweiß auf «Главная» nur für Nutzer, die es eingeschaltet haben oder schon eintragen (Ring und Zeile, eine Regel). */
export function useProteinVisible() {
  const app = useAppStore();
  const athlete = useAthleteStore();
  return computed(() => app.settings.showProtein || athlete.proteinEntries.some((e) => e.pending !== 'delete') || athlete.daily.some((d) => (d.proteinG ?? 0) > 0));
}
