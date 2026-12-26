<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, reactive, useTemplateRef, watch, watchEffect } from 'vue';
import { storeToRefs } from 'pinia';
import { useAppStore } from '@/stores/app';
import ToastStack from '@/components/ToastStack.vue';
import UpdateBanner from '@/components/UpdateBanner.vue';
import RestTimer from '@/components/RestTimer.vue';
import Spinner from '@/components/Spinner.vue';
import AppHeader from '@/components/AppHeader.vue';
import WorkoutView from '@/components/workout/WorkoutView.vue';
import StartPanel from '@/components/workout/StartPanel.vue';
import TrainingStart from '@/components/workout/TrainingStart.vue';
import ExercisePicker from '@/components/workout/ExercisePicker.vue';
import SessionBar from '@/components/SessionBar.vue';
import FinishModal from '@/components/FinishModal.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { t } from '@/i18n';
import { tap } from '@/lib/native';
import { useTabSwipe } from '@/lib/tabSwipe';
import { useGoalsStore } from '@/stores/goals';
import { useRoutinesStore } from '@/stores/routines';
import { usePlannedStore } from '@/stores/planned';
import { useAiStore } from '@/stores/ai';
import { useRemindersStore } from '@/stores/reminders';
import { clearWidget, startWidgetSync } from '@/stores/widget';
import { useHealthStore } from '@/stores/health';
import { useAthleteStore } from '@/stores/athlete';
const athlete = useAthleteStore();
import { appearance, newLookOffer, setSkyMode } from '@/lib/theme';
import { useUiStore } from '@/stores/ui';
import { useOnboardingStore } from '@/stores/onboarding';
import { useTourStore } from '@/stores/tour';
import { useConsentStore } from '@/stores/consent';

// Seltener gebrauchte Teile als eigene Chunks (kleineres Start-Bundle; offline per Service-Worker-Cache verfügbar):
// Auswertungen inkl. Chart.js, Plan, Satz-Dialog mit Animationen, Einstellungen, Editoren.
const loadData = () => import('@/components/data/DataView.vue');
const DataView = defineAsyncComponent(loadData);
// Anmeldung: braucht nur, wer abgemeldet ist - angemeldete Nutzer laden den Code nie
const AuthView = defineAsyncComponent({ loader: () => import('@/components/AuthView.vue'), loadingComponent: Spinner, delay: 150 });
const loadPlan = () => import('@/components/PlanView.vue');
const PlanView = defineAsyncComponent(loadPlan);
const SetModal = defineAsyncComponent(() => import('@/components/SetModal.vue'));
const CustomExerciseModal = defineAsyncComponent(() => import('@/components/CustomExerciseModal.vue'));
const SettingsModal = defineAsyncComponent(() => import('@/components/SettingsModal.vue'));
const TourOverlay = defineAsyncComponent(() => import('@/components/TourOverlay.vue'));
const OnboardingSheet = defineAsyncComponent(() => import('@/components/OnboardingSheet.vue'));
const ConsentSheet = defineAsyncComponent(() => import('@/components/ConsentSheet.vue'));
const LegalSheet = defineAsyncComponent(() => import('@/components/LegalSheet.vue'));
const ProgramEditor = defineAsyncComponent(() => import('@/components/ProgramEditor.vue'));
const MatchModal = defineAsyncComponent(() => import('@/components/MatchModal.vue'));
const TeamModal = defineAsyncComponent(() => import('@/components/TeamModal.vue'));
const RecoveryCodesModal = defineAsyncComponent(() => import('@/components/RecoveryCodesModal.vue'));
const ExerciseInfoSheet = defineAsyncComponent(() => import('@/components/ExerciseInfoSheet.vue'));
const GoalSheet = defineAsyncComponent(() => import('@/components/GoalSheet.vue'));
const RoutineSheet = defineAsyncComponent(() => import('@/components/RoutineSheet.vue'));
const RoutineDetailSheet = defineAsyncComponent(() => import('@/components/RoutineDetailSheet.vue'));
const RoutineLibrarySheet = defineAsyncComponent(() => import('@/components/RoutineLibrarySheet.vue'));
const RoutinePlayer = defineAsyncComponent(() => import('@/components/RoutinePlayer.vue'));
const FitnessTestSheet = defineAsyncComponent(() => import('@/components/athlete/FitnessTestSheet.vue'));
const TestDayPlayer = defineAsyncComponent(() => import('@/components/athlete/testday/TestDayPlayer.vue'));
const PlannedSheet = defineAsyncComponent(() => import('@/components/PlannedSheet.vue'));
const HoldTimer = defineAsyncComponent(() => import('@/components/workout/HoldTimer.vue'));
const PlanBuilderSheet = defineAsyncComponent(() => import('@/components/PlanBuilderSheet.vue'));
const WorkoutSummarySheet = defineAsyncComponent(() => import('@/components/WorkoutSummarySheet.vue'));
const AiCoachSheet = defineAsyncComponent(() => import('@/components/AiCoachSheet.vue'));
const AthleteProfileSheet = defineAsyncComponent(() => import('@/components/AthleteProfileSheet.vue'));
const CoachMemorySheet = defineAsyncComponent(() => import('@/components/CoachMemorySheet.vue'));
// Saison-Deko nur im Halloween-Theme laden
const HalloweenDecor = defineAsyncComponent(() => import('@/components/decor/HalloweenDecor.vue'));
const StrikerDecor = defineAsyncComponent(() => import('@/components/decor/StrikerDecor.vue'));

const app = useAppStore();
const goals = useGoalsStore();
const routines = useRoutinesStore();
const planned = usePlannedStore();
const aiStore = useAiStore();
const onboarding = useOnboardingStore();
const tour = useTourStore();
const consent = useConsentStore();
const { booting, isAuthenticated, tab, authMode, sessionActive } = storeToRefs(app);

/** Dialog-Chunks erst beim ersten Öffnen laden - danach bleiben sie gemountet (Schließen-Animation bleibt erhalten). */
const used = reactive({ set: false, custom: false, settings: false, editor: false, match: false, team: false, codes: false, info: false, goal: false, routine: false, routineDetail: false, library: false, player: false, tests: false, testDay: false, planned: false, hold: false, builder: false, summary: false, ai: false, profile: false, memory: false, onboarding: false, tour: false, consent: false, legal: false });
watchEffect(() => {
  if (app.setModal.open) used.set = true;
  if (app.customModal.open) used.custom = true;
  if (app.settingsOpen) used.settings = true;
  if (app.programEditor.open) used.editor = true;
  if (app.matchModal.open) used.match = true;
  if (app.teamModal.open) used.team = true;
  if (app.recoveryCodes) used.codes = true;
  if (app.exerciseInfo) used.info = true;
  if (goals.draft.open) used.goal = true;
  if (routines.editor.open) used.routine = true;
  if (routines.detailId) used.routineDetail = true;
  if (routines.libraryOpen) used.library = true;
  if (routines.playerId) used.player = true;
  if (athlete.testSheet.open) used.tests = true;
  if (athlete.testDayOpen) used.testDay = true;
  if (planned.editor.open) used.planned = true;
  if (app.holdTimer) used.hold = true;
  if (app.planBuilder.open) used.builder = true;
  if (app.summary) used.summary = true;
  if (aiStore.open) used.ai = true;
  if (aiStore.profileOpen) used.profile = true;
  if (aiStore.memoryOpen) used.memory = true;
  if (onboarding.open) used.onboarding = true;
  if (tour.open) used.tour = true;
  if (consent.askHealth || consent.ai.open) used.consent = true;
  if (consent.doc) used.legal = true;
});

onMounted(() => { void app.init(); });

// Seitlich wischen wechselt die Hauptseite. Nicht während einer Einheit (dort löscht der Wisch einen Satz) und nicht auf inneren
// Seiten (dort heißt er «Zurück», PlanView, TrainingStart, DataView)
const pages = useTemplateRef<HTMLElement>('pages');
const { next: nextTab } = useTabSwipe(pages, tab, () => !sessionActive.value && !pages.value?.querySelector('[data-back]'), () => tap());
/** Beim Wischen stehen kurz zwei Seiten nebeneinander, sonst nur die gewählte. */
const panes = computed(() => (nextTab.value ? [tab.value, nextTab.value] : [tab.value]));

/** Angemeldet und geladen: feste Leisten und der gemeinsame Rahmen (sonst Anmeldung oder Ladeanzeige). */
const framed = computed(() => !booting.value && isAuthenticated.value && authMode.value !== 'reset');
// Die Anmeldung ist länger als der Bildschirm: danach nicht auf halber Höhe unter der festen Leiste ankommen
watch(framed, (on) => { if (on) window.scrollTo(0, 0); }, { flush: 'post' });
// Seiten der Nachbarn vorab laden, damit beim ersten Wischen keine leere Fläche hereinfährt
watch(framed, (on) => { if (on) window.setTimeout(() => { void loadPlan().catch(() => undefined); void loadData().catch(() => undefined); }, 1200); }, { immediate: true });

// Erinnerungen: nach der Anmeldung planen, beim Abmelden löschen (enthalten Namen der Routinen)
const reminders = useRemindersStore();
// iPhone-Widget: Schnappschuss der nächsten Tage aktuell halten bzw. leeren
watch(isAuthenticated, (signedIn) => {
  if (signedIn) { void reminders.start(); startWidgetSync(); void useHealthStore().start(); } else { void reminders.clear(); void clearWidget(); }
}, { immediate: true });
// «Главная» mit Himmel: der Seitenhintergrund darunter ist der dunkle Boden (app.css)
watch([isAuthenticated, tab, booting], () => { document.documentElement.classList.toggle('is-home', isAuthenticated.value && !booting.value && tab.value === 'Home'); }, { immediate: true });
// Neuer Look: bisherigen Nutzern einmal anbieten, nie still umstellen
watch([isAuthenticated, booting], ([signedIn, boot]) => {
  if (!signedIn || boot || !newLookOffer.value) return;
  newLookOffer.value = false;
  useUiStore().toast(t('appearance.newLook'), 'info', { label: t('appearance.tryLook'), run: () => setSkyMode('auto') }, 10000);
}, { immediate: true });

// Mitteilung angetippt: Startbildschirm zeigen (Routinen, Einheit des Tages, Wochenbericht liegen dort)
watch(() => reminders.focus, (f) => {
  if (!f || sessionActive.value) return;
  // Check-in: direkt die Eingabe öffnen (liegt im Plan-Tab)
  if (f.kind === 'checkIn') { tab.value = 'Plan'; app.openCheckIn(); return; }
  tab.value = 'Home';
});

</script>

<template>
  <div class="relative mx-auto w-full px-4 sm:px-8" :class="framed ? 'page max-w-3xl pb-40' : 'max-w-5xl pb-8 pt-4 sm:pt-8'">
    <div class="bg-orb-1"></div>
    <div class="bg-orb-2"></div>
    <HalloweenDecor v-if="appearance.theme === 'halloween'" />
    <StrikerDecor v-else-if="appearance.theme === 'striker'" />

    <ToastStack />
    <UpdateBanner />
    <RestTimer />

    <Spinner v-if="booting" class="py-40" />
    <AuthView v-else-if="!isAuthenticated || authMode === 'reset'" />

    <template v-else>
      <AppHeader />

      <!-- Verschoben wird nur, solange der Finger liegt (lib/tabSwipe.ts): dauerhaftes Transform/Opacity über lange Seiten brachte Safari auf dem iPhone zum Absturz -->
      <main ref="pages" class="relative" :class="{ 'swipe-nav': !sessionActive }">
        <div v-for="key in panes" :key="key" :data-pane="key" :class="{ 'pane-next': key !== tab }" :inert="key !== tab">
          <StartPanel v-if="key === 'Home'" />
          <section v-else-if="key === 'Training'">
            <!-- Läuft eine Einheit: Blöcke mit Sätzen. Sonst: Einstieg, der Katalog öffnet sich von dort. -->
            <WorkoutView v-if="sessionActive" />
            <TrainingStart v-else />
          </section>
          <PlanView v-else-if="key === 'Plan'" />
          <DataView v-else-if="key === 'Data'" />
        </div>
      </main>

      <SessionBar />
      <ExercisePicker />
      <SetModal v-if="used.set" />
      <CustomExerciseModal v-if="used.custom" />
      <SettingsModal v-if="used.settings" />
      <ProgramEditor v-if="used.editor" />
      <FinishModal />
      <MatchModal v-if="used.match" />
      <TeamModal v-if="used.team" />
      <ExerciseInfoSheet v-if="used.info" />
      <GoalSheet v-if="used.goal" />
      <RoutineDetailSheet v-if="used.routineDetail" />
      <RoutineLibrarySheet v-if="used.library" />
      <RoutinePlayer v-if="used.player" />
      <FitnessTestSheet v-if="used.tests" />
      <TestDayPlayer v-if="used.testDay" />
      <PlannedSheet v-if="used.planned" />
      <RoutineSheet v-if="used.routine" />
      <HoldTimer v-if="used.hold" />
      <PlanBuilderSheet v-if="used.builder" />
      <WorkoutSummarySheet v-if="used.summary" />
      <AiCoachSheet v-if="used.ai" />
      <AthleteProfileSheet v-if="used.profile" />
      <CoachMemorySheet v-if="used.memory" />
      <OnboardingSheet v-if="used.onboarding" />
      <TourOverlay v-if="used.tour" />
    </template>

    <ConsentSheet v-if="used.consent && isAuthenticated" />
    <LegalSheet v-if="used.legal" />
    <RecoveryCodesModal v-if="used.codes" />
    <ConfirmDialog />
  </div>
</template>
