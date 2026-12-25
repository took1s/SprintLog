// Was ist heute dran? EINE Quelle für «Главная» (TodayHero) und «Тренировка» (TrainingStart),
// damit beide Bildschirme nie verschiedene Einheiten anbieten.
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useAppStore } from '@/stores/app';
import { usePlannedStore } from '@/stores/planned';
import { mdInfo } from '@/lib/matchDay';
import { weekdayHints } from '@/lib/program';
import { localDay } from '@/lib/wellness';

export type TodayMode = 'running' | 'replacement' | 'plan' | 'verdict';

/** "Push (Fr, MD-2)" -> "Push": Wochentag und Spielphase stehen schon daneben. */
export const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, (part) => (weekdayHints(part).length ? '' : part)) || name;

/** Schriftgröße der Überschrift: das längste Wort zählt ("Oberkörperkraft" braucht auf 320 px weniger als "Тяга, руки и кор"). */
export function headingSize(heading: string) {
  const longest = Math.max(...heading.split(/[\s-]+/).map((w) => w.length));
  return { 'is-long': heading.length > 30 || longest > 13, 'is-giant': longest > 18 };
}

export function useTodaySession() {
  const { activeProgram, clockDate, coach, newcomer, programInfo, sessionActive } = storeToRefs(useAppStore());
  const planned = usePlannedStore();

  const today = computed(() => localDay(clockDate.value));
  const md = computed(() => mdInfo(today.value, activeProgram.value));
  /** Allererster Start: eine klare Aufforderung statt Tagesurteil. */
  const first = computed(() => newcomer.value && coach.value.kind === 'train');
  /** Heute ersetzt eine Einheit (meist vom Coach) den Plan-Tag: sie ist der Haupt-Knopf, der Plan-Tag rückt weiter. */
  const replacement = computed(() => (planned.replacementToday?.status === 'planned' ? planned.replacementToday : null));
  const next = computed(() => (!replacement.value && activeProgram.value && programInfo.value?.next ? programInfo.value.next : null));
  const mdAdjust = computed(() => (md.value && md.value.label !== 'MD' && md.value.volume < 1 ? Math.round((1 - md.value.volume) * 100) : 0));
  /**
   * Der Plan-Tag ist nur dann Überschrift und Haupt-Knopf, wenn er heute dran ist und der Coach heute Training sieht.
   * Ruhetag, Spieltag oder Mannschaftstraining: er steht ruhig als "Als Nächstes" da - sonst schreit der Bildschirm
   * "Trainieren!", während der Trainer "Ruhetag" sagt.
   */
  const nextIsToday = computed(() => {
    const info = programInfo.value;
    return !!next.value && (info?.nextBy !== 'weekday' || !info?.nextDate || localDay(info.nextDate) <= today.value);
  });
  /**
   * Der Coach sagt "Ruhetag", obwohl der Wochenplan heute Training vorsieht (Belastungssprung, heute schon trainiert):
   * Die Plan-Zeile erklärt das, statt mit "Heute laut Plan" zu widersprechen. Nur Text - am Plan ändert sich nichts.
   */
  const restInstead = computed(() => coach.value.kind === 'rest' && nextIsToday.value && programInfo.value?.nextBy === 'weekday');
  const nextPrimary = computed(() => nextIsToday.value && ['train', 'light', 'rehab'].includes(coach.value.kind));
  const mode = computed<TodayMode>(() => (sessionActive.value ? 'running' : replacement.value ? 'replacement' : nextPrimary.value ? 'plan' : 'verdict'));

  return { first, md, mdAdjust, mode, next, replacement, restInstead };
}
