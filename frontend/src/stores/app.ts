// Zentraler App-Zustand (Pinia Setup-Store): Auth, Daten + Offline-Sync, laufende Einheit, Pläne, Einstellungen.
// Fachlogik liegt in src/lib (unit-getestet); hier wird sie mit Zustand, API und Persistenz verbunden.

import { closeTopSheet } from '@/lib/gestures';
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { createApi, type Api, type FieldErrors, forAccount, isApiError } from '../lib/api';
import { waitForServer } from '../lib/serverWake';
import { Keys, userKeys, readJson, writeJson, remove, decodeToken, newClientId } from '../lib/storage';
import { createAckLog, isTemporaryError, mergeFresh } from '../lib/clientSync';
import { countUnsent, keepOnlyUnsent } from '../lib/unsent';
import { syncQueue, queueAsWorkouts, migrateLegacyQueue, QueueStatus, isUpdate } from '../lib/sync';
import { fetchChanges, mergeChanges, sortHistory } from '../lib/history';
import {
  bestHold, holdWeight,
  TrackingType, trackingOf, epley1RM, setSpeed, msToKmh, trainingZone, roundTo, exerciseKey,
  computeRecords, detectPRs, workoutKey, summarizeWorkout, groupSetsByExercise, metricsFor,
  exerciseSeries, weeklyTotals, weekStreak, muscleDistribution, activityHeatmap, lastSetFor,
  usageCounts, lastSetsByKey, inferWorkoutType, percentChange, dateKey, betterAssist, type ExerciseRecord, type MetricOption,
} from '../lib/analytics';
import { formatNumber, formatClock, formatDate, formatRelative, formatSeconds, describeSet, toLocalInput } from '../lib/format';
import { unlockAudio, playRestAlarm, createWakeLock } from '../lib/feedback';
import { createSignalScheduler } from '../lib/signals';
import { alarmHaptic, isNative, loadNativeSession, nativeSession, recordHaptic, scheduleRestNotification, setKeepAwake, tap } from '../lib/native';
import { exportCsv, exportJson } from '../lib/export';
import { restSeconds } from '../lib/restSeconds';
import { BODYWEIGHT_EXERCISES } from '../lib/bodyweight';
import { blockOrder, ghostFor, matchScore, normalize, previousSets, type GhostValues } from '../lib/workout';
import { exerciseAliases } from '../i18n/aliases';
import { roundedWatchHours, sleepNights } from '../lib/sleep';
import { assessReadiness, readinessScorer } from '../lib/readiness';
import { localDay, readinessAdvice, readinessTrend, weeklyAverage, WELLNESS_FIELDS, type WellnessEntry, type WellnessField } from '../lib/wellness';
import {
  programStatus, suggestTarget, setsDone, loadStatus, ZONE_INFO, effectivePrescription, programProgress,
  emptyProgramDraft, emptyDraftRow, toDraft, draftToPayload,
  type ProgramDraft, type DraftDay, type TargetSuggestion, type DraftExercise,
} from '../lib/program';
import type { WeeklyMetric } from '../lib/charts';
import type {
  AuthResult, AuthUser, Exercise, ExerciseNote, Profile, ProgramDay, ProgramExercise, ProgramTemplate, QueueEntry,
  TrackingType as TrackingTypeValue, TrainingProgram, Workout, WorkoutSet,
  WorkoutHealth, TeamFocus, TeamParticipation,
} from '../types';
import { applyWorkoutOps, gymKey, isGymDependent, liveSessionText, type WorkoutOp } from '../lib/liveWorkout';
import { useUiStore } from './ui';
import { useGoalsStore, type GoalView } from './goals';
import { useRoutinesStore } from './routines';
import { usePlannedStore } from './planned';
import { adjustForMd, mdInfo, type MdLabel } from '../lib/matchDay';
import { mdWhen } from '../lib/matchDayText';
import { useAthleteStore } from './athlete';
import { useAiStore } from './ai';
import type { PlannedWorkout } from '../lib/planned';
import { alternativesFor, type Alternative } from '../lib/alternatives';
import { pairingsFor, type Pairing } from '../lib/pairings';
import { isHomeFriendly } from '../lib/exerciseMeta';
import { groupByZone, zonesOf, type FamilyKey, type Zone } from '../lib/exerciseZones';
import { hasSchedule, isTeamDay, kindOf, nextDayOf, weekdayOf, type Schedule } from '../lib/schedule';
import { estimateRecovery, recoveryStatus, type RecoveryEstimate } from '../lib/recovery';
import { dailyLine, eventLine, isMilestone, startTrigger } from '../lib/motivation';
import { coachToday, regionsOf } from '../lib/coach';
import { effortScale } from '../lib/effort';
import { answersFor } from '../lib/onboarding';
import { markNewcomer, useOnboardingStore } from './onboarding';
import { useConsentStore } from './consent';
import { CONSENT_VERSION } from '../legal/version';
import { recommendPlans, scheduleFor, type PlanAnswers } from '../lib/planBuilder';
import { regionOf } from '../lib/recovery';
import { isLocalExerciseId, localExerciseId, mergeExercises, queueHasLocalExercises, remapIds, remapKeys, remapQueue, remapSets } from '../lib/offlineExercises';
import type { ProgressRange } from '../lib/progress';
import { t, tn, tDynamic, intlLocale, textIn, loadAllLocales, SUPPORTED_LOCALES } from '../i18n';
import { setPlanTranslations, templateText, exerciseName as trExerciseName, dayName as trDayName, programName as trProgramName } from '../i18n/content';

// ---------- Konstanten ----------

export const DEFAULT_SETTINGS = Object.freeze({
  restGym: 90,
  restField: 120,
  autoTimer: true,
  sound: true,
  /** Musik anderer Apps kurz vor dem Signal leiser stellen. */
  duckMusic: true,
  /** Leise 3-2-1-Ticks vor dem Ende von Pause und Zeit-Satz. */
  countdown: true,
  vibration: true,
  wakeLock: true,
  showTechnique: true,
  /** Anstrengung pro Satz als RIR (Wdh. in Reserve) statt RPE anzeigen/eingeben. Gespeichert wird immer RPE (RIR = 10 - RPE). */
  /** Fachbegriffe (RPE, RIR) statt einfacher Worte. Aus für Neue; wer die App schon nutzte, behält sie (siehe init). */
  expertTerms: false,
  useRir: false,
  /** Nach jedem Satz kurz RPE/RIR abfragen (eine Zeile unter dem Satz, ohne Dialog). */
  rpePrompt: true,
  /** Motivations-Zeilen auf dem Startbildschirm, bei Rekorden und nach dem Training. */
  motivation: true,
  /** Protein-Zeile auf dem Startbildschirm. Wer schon Protein einträgt, sieht sie immer. */
  showProtein: true,
});
export type Settings = { -readonly [K in keyof typeof DEFAULT_SETTINGS]: (typeof DEFAULT_SETTINGS)[K] extends boolean ? boolean : number };

const DEFAULTS = Object.freeze({ weight: 20, reps: 10, distance: 30, time: 4.5, duration: 60, cardio: 20 * 60 });

/** RPE-Werte für Sätze (Reps in Reserve: 10 = Maximum, 8 = noch 2 Wiederholungen möglich). */

/** Session-RPE nach Borg CR-10 (Foster). */
export const SESSION_RPE = Object.freeze([
  { value: 1, label: 'Very easy' }, { value: 2, label: 'Easy' }, { value: 3, label: 'Moderate' },
  { value: 4, label: 'Somewhat hard' }, { value: 5, label: 'Hard' }, { value: 6, label: 'Hard+' },
  { value: 7, label: 'Very hard' }, { value: 8, label: 'Very hard+' }, { value: 9, label: 'Extreme' },
  { value: 10, label: 'Maximal' },
]);

export type Tab = 'Home' | 'Training' | 'Plan' | 'Data';
/** Umschalter "Gym / Platz" im Bereich Training. */
export type TrainingArea = 'Gym' | 'Football';
/** Workout-Typ eines Spiels (ohne Sätze). */
export const MATCH = 'Match';
/** Mannschaftstraining im Verein: ohne Sätze, Minuten × sRPE zählen in die Last. */
export const TEAM = 'Team';
/** Seiten hinter den Kacheln und Zeilen von «Данные». */
export type SettingsPage = 'profile' | 'training' | 'look' | 'reminders' | 'data' | 'account';
export type DataPage = 'overview' | 'ai' | 'history' | 'progress' | 'records' | 'calendar' | 'body' | 'sleep' | 'tests' | 'watch';
export type SortMode = 'fav' | 'freq' | 'recent' | 'az' | 'za';

// ---------- Typen der laufenden Einheit ----------

export interface SessionSet extends WorkoutSet {
  exerciseId: number;
  exerciseName: string;
  trackingType: TrackingTypeValue;
}

export interface PlanTarget extends ProgramExercise {
  name?: string;
  /** Ersetzt (z. B. kein Ball da): Name der Übung aus dem Plan. */
  replacedFrom?: string;
  category: string;
  suggestion: TargetSuggestion;
}

export interface SessionPlan {
  programId?: number;
  programName?: string;
  /** Plan-Tag; null bei einer geplanten Einzel-Einheit. */
  dayId: number | null;
  dayName: string;
  targets: PlanTarget[];
  /** Geplante Einzel-Einheit (lib/planned.ts), wird beim Speichern als erledigt markiert. */
  plannedId?: string | null;
  /** Match-Day-Phase beim Start; Sätze/RPE wurden angepasst (volume < 1). */
  md?: { label: MdLabel; volume: number; rpeCap: number | null } | null;
}

type Editing = { kind: 'server'; id: number; clientId?: string | null } | { kind: 'pending'; clientId: string };

export interface SessionMeta {
  date: string;
  durationSeconds?: number | null;
  sessionRpe?: number | null;
  quality?: number | null;
  notes?: string | null;
  programDayId?: number | null;
}

export interface Session {
  startedAt: string | null;
  sets: SessionSet[];
  editing: Editing | null;
  meta: SessionMeta | null;
  plan: SessionPlan | null;
  /** Reihenfolge der Übungs-Blöcke (auch Übungen ohne Satz - "hinzugefügt, kommt gleich"). */
  order?: number[];
  /** Geplante Sätze pro Übung (z. B. aus "Wiederholen") - belegen den n-ten Satz vor. */
  templates?: Record<number, WorkoutSet[]>;
  /** Abgeschlossene Übungen: kein vorausgefüllter nächster Satz mehr (bis "+ Satz"). */
  done?: number[];
  /** Studio dieser Einheit; undefined = aktuelles Studio aus den Einstellungen, null = ohne Studio. */
  gym?: string | null;
  /** Notizen / Auslassungen pro Übung (für den Verlauf und die KI). */
  notes?: Record<number, ExerciseNote>;
  /** Hinweise der KI pro Übung ("Kern zum Abschluss") - stehen unter dem Titel. */
  hints?: Record<number, string>;
  /** clientId eines gescheiterten Speicherversuchs: der nächste nimmt dieselbe, falls der Server die Einheit doch schon hat. */
  finishId?: string;
}

/** Ein Übungs-Block der laufenden Einheit (Anzeige). */
export interface WorkoutBlock {
  exercise: Exercise;
  sets: (SessionSet & { index: number })[];
  workingDone: number;
  target: PlanTarget | null;
  previous: WorkoutSet[];
  ghost: GhostValues;
  /** Übung abgeschlossen (Geister-Satz ausgeblendet). */
  done: boolean;
  /** Kraft-Ziel dieser Übung mit Vorgabe für heute. */
  goal: GoalView | null;
  /** Notiz oder Auslassung dieser Übung in der Einheit. */
  note: ExerciseNote | null;
  /** Hinweis der KI zu dieser Übung. */
  hint: string | null;
}

export type PickerFilter = 'recent' | 'favorites' | 'all';

export const sortOptions: readonly { key: SortMode; label: string }[] = Object.freeze([
  { key: 'fav', label: 'Favorites' },
  { key: 'freq', label: 'Most used' },
  { key: 'recent', label: 'Recently trained' },
  { key: 'az', label: 'A - Z' },
  { key: 'za', label: 'Z - A' },
]);

const EMPTY_SESSION = (): Session => ({ startedAt: null, sets: [], editing: null, meta: null, plan: null });

interface SetModal {
  open: boolean;
  exercise: Exercise | null;
  editIndex: number | null;
  weight: number;
  reps: number;
  distance: number;
  time: number;
  rpe: number | null;
  isWarmup: boolean;
  note: string;
  showNote: boolean;
  /** Ausdauergerät: optionale Kennzahlen vom Display. */
  level: number | null;
  power: number | null;
  heartRate: number | null;
  cadence: number | null;
  calories: number | null;
}

interface Timer { endAt: number | null; duration: number }

const closedSetModal = (): SetModal => ({
  open: false, exercise: null, editIndex: null, weight: 0, reps: 0, distance: 0, time: 0, rpe: null, isWarmup: false, note: '', showNote: false,
  level: null, power: null, heartRate: null, cadence: null, calories: null,
});

const wakeLock = createWakeLock();
let reloadOnControllerChange = false;

/** Token einer älteren App-Version (localStorage). Wird beim ersten Refresh gegen eine Cookie-Sitzung getauscht. */
function readLegacyToken(): string | null {
  try { return localStorage.getItem(Keys.token) || null; } catch { return null; }
}
function removeLegacyToken(): void { remove(Keys.token); }

export type AuthMode = 'login' | 'register' | 'recover' | 'forgot' | 'reset';

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isNetworkError = (e: unknown) => isApiError(e) && e.isNetwork;
/** Danach gilt ein laufender Sync als hängend und ein neuer darf starten (ein Request hat 15 s Timeout, Refresh inklusive ~45 s). */
export const SYNC_LOCK_MS = 60_000;

export const useAppStore = defineStore('app', () => {
  const ui = useUiStore();
  const { toast, confirm } = ui;
  const goalsStore = useGoalsStore();
  const routinesStore = useRoutinesStore();
  const plannedStore = usePlannedStore();
  const athleteStore = useAthleteStore();
  const onboardingStore = useOnboardingStore();
  const consentStore = useConsentStore();

  // =====================================================================
  // Zustand
  // =====================================================================

  // Auth (die Sitzung selbst liegt in httpOnly-Cookies - hier nur, wer angemeldet ist)
  const user = ref<AuthUser | null>(null);
  const authMode = ref<AuthMode>('login');
  const authForm = ref({ username: '', password: '', code: '', newPassword: '', login: '', consent: false });
  const authNotice = ref('');
  const authOptions = ref({ emailEnabled: false });
  const resetToken = ref<string | null>(null);
  /** Frisch erzeugte Wiederherstellungscodes - werden genau einmal angezeigt. */
  const recoveryCodes = ref<string[] | null>(null);
  const authBusy = ref(false);
  /** Anmeldung wartet, weil der Server erst aufwacht (Render Free): Hinweis statt endlosem Kreisel. */
  const serverWaking = ref(false);
  const authError = ref('');
  const authFields = ref<FieldErrors>({});
  const booting = ref(true);

  // Verbindung / Sync
  const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
  /**
   * Erfolgreiche Antwort = online - außer das Gerät meldet gerade "offline": eine Antwort, die kurz vor dem
   * Netzverlust unterwegs war, darf den Offline-Status nicht wieder überschreiben (Rennen, in E2E-Tests sichtbar).
   */
  const markOnline = () => { online.value = typeof navigator === 'undefined' || navigator.onLine !== false; };
  const syncing = ref(false);
  const updateWorker = ref<ServiceWorker | null>(null);

  // Daten
  const exercises = ref<Exercise[]>([]);
  const history = ref<Workout[]>([]);
  const favorites = ref<number[]>([]);
  const queue = ref<QueueEntry[]>([]);
  const loadingExercises = ref(false);
  const loadingHistory = ref(false);
  /** Verlauf mindestens einmal geladen (oder als Kopie da) - erst dann heißt "leer" wirklich "noch nie trainiert". */
  const historyKnown = ref(false);
  const programs = ref<TrainingProgram[]>([]);
  const templates = ref<ProgramTemplate[]>([]);
  const loadingPrograms = ref(false);
  const programEditor = ref({ open: false, draft: emptyProgramDraft() as ProgramDraft, busy: false, error: '' });
  const expandedDay = ref<number | null>(null);

  // Navigation
  const tab = ref<Tab>('Home');
  const area = ref<TrainingArea>('Gym');
  /** Bereich Training öffnen; `where` stellt den Umschalter Gym/Platz (z. B. passend zum Plan-Tag). */
  function openTraining(where?: TrainingArea) {
    if (where) area.value = where;
    tab.value = 'Training';
  }
  const areaOf = (sets: readonly { category?: string }[]): TrainingArea => (sets.some((s) => s.category === 'Football') && !sets.some((s) => s.category === 'Gym') ? 'Football' : 'Gym');
  /** Offene Seite im Datenbereich; null = die Kacheln. */
  const dataPage = ref<DataPage | null>(null);
  /** Kalender auf diesem Tag öffnen (yyyy-MM-dd); CalendarPanel übernimmt und setzt zurück. */
  const calendarFocus = ref<string | null>(null);
  function openCalendarDay(day: string) {
    calendarFocus.value = day;
    tab.value = 'Data';
    dataPage.value = 'calendar';
  }

  // Übungsliste
  const search = ref('');
  const sortMode = ref<SortMode>('fav');
  const sortOpen = ref(false);
  const muscleFilters = ref<string[]>([]);
  /** Nur Übungen ohne Sportgerät (Katalog und Auswahl gemeinsam). Bewusst nicht gespeichert: im Studio soll nichts unbemerkt fehlen. */
  const homeOnly = ref(false);

  // Laufende Einheit
  const session = ref<Session>(EMPTY_SESSION());
  const showReview = ref(false);
  const finishModal = ref({ open: false, sessionRpe: null as number | null, quality: null as number | null, notes: '', date: '', durationMin: null as number | null, error: '' });

  // Satz-Dialog
  const setModal = ref<SetModal>(closedSetModal());

  // Eigene Übung
  const customModal = ref({ open: false, name: '', category: 'Gym', muscleGroup: '', trackingType: TrackingType.WeightReps as TrackingTypeValue, isAssisted: false, perSide: false, busy: false, error: '', addToWorkout: false });

  // Einstellungen
  const settingsOpen = ref(false);
  /** Geöffneter Abschnitt der Einstellungen; null = Übersicht. */
  const settingsPage = ref<SettingsPage | null>(null);
  const settings = ref<Settings>({ ...DEFAULT_SETTINGS });
  const profile = ref<Profile | null>(null);
  const deleteAccount = ref({ open: false, password: '', busy: false, error: '' });
  const security = ref({ section: '' as '' | 'password' | 'email' | 'codes', current: '', next: '', email: '', busy: false, error: '', notice: '' });

  // Pausentimer
  const timer = ref<Timer>({ endAt: null, duration: 0 });
  const now = ref(Date.now());    // Sekundentakt (Timer, Session-Dauer)
  const clock = ref(Date.now());  // Minutentakt (Auswertungen)

  // Auswertungen
  const historyFilter = ref<'all' | 'Gym' | 'Football' | 'Hybrid' | 'Match' | 'Team'>('all');
  const historyLimit = ref(20);
  const progress = ref<{ key: string; metric: string; range: ProgressRange }>({ key: '', metric: '', range: 'all' });
  const weeklyMetric = ref<WeeklyMetric>('volume');
  const selectedDay = ref<string | null>(null);

  // =====================================================================
  // Abgeleitete Werte
  // =====================================================================

  const isAuthenticated = computed(() => !!user.value);
  const keys = computed(() => (user.value ? userKeys(user.value.userId) : null));

  const exercisesById = computed(() => new Map(exercises.value.map((e) => [e.id, e])));

  /**
   * Eigenschaften der Übung an jeden Satz: Tracking-Typ, unterstützt, pro Seite. Der Katalog ist die Quelle - ältere
   * gespeicherte Sätze kennen z. B. "Ausdauergerät" oder "Gravitron = weniger ist besser" noch nicht.
   */
  function withTraits(w: Workout, byId: Map<number, Exercise>): Workout {
    let changed = false;
    const sets = (w.sets ?? []).map((s) => {
      const ex = s.exerciseId != null ? byId.get(s.exerciseId) : undefined;
      if (!ex || (s.trackingType === ex.trackingType && !!s.isAssisted === !!ex.isAssisted && !!s.perSide === !!ex.perSide)) return s;
      changed = true;
      return { ...s, trackingType: ex.trackingType, isAssisted: !!ex.isAssisted, perSide: !!ex.perSide };
    });
    return changed ? { ...w, sets } : w;
  }

  /** Server-Historie + noch nicht synchronisierte Einheiten, neueste zuerst. */
  const allWorkouts = computed<Workout[]>(() => {
    const pending = queueAsWorkouts(queue.value);
    const pendingIds = new Set(pending.map((w) => w.clientId));
    // Noch nicht synchronisierte Änderungen ersetzen die Server-Version in der Anzeige.
    const updatedIds = new Set(pending.filter((w) => w.op === 'update').map((w) => w.id));
    const synced = history.value.filter((w) => !(w.clientId && pendingIds.has(w.clientId)) && !updatedIds.has(w.id));
    const byId = exercisesById.value;
    return [...pending, ...synced].map((w) => withTraits(w, byId)).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  });

  // ---------- Studios ----------
  // Liste und aktuelles Studio pro Gerät; dazu jedes Studio, das in der Historie vorkommt (z. B. vom anderen Gerät).
  const savedGyms = ref<string[]>(readJson<string[]>(Keys.gyms, []));
  const currentGym = ref<string | null>(readJson<string | null>(Keys.currentGym, null));
  const gyms = computed(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (g: string | null | undefined) => { const k = gymKey(g); if (k && !seen.has(k)) { seen.add(k); list.push(g!.trim()); } };
    savedGyms.value.forEach(add);
    allWorkouts.value.forEach((w) => add(w.gym));
    return list;
  });
  /** Hauptstudio: Einheiten ohne Angabe zählen hierzu (ältere Einheiten vor dieser Funktion). */
  const mainGym = computed(() => gyms.value[0] ?? null);
  function persistGyms() { writeJson(Keys.gyms, savedGyms.value); writeJson(Keys.currentGym, currentGym.value); }
  function addGym(name: string): boolean {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!clean) return false;
    if (gyms.value.some((g) => gymKey(g) === gymKey(clean))) { toast(t('gym.exists'), 'info'); return false; }
    savedGyms.value = [...gyms.value, clean];
    persistGyms();
    return true;
  }
  function removeGym(name: string) {
    savedGyms.value = gyms.value.filter((g) => gymKey(g) !== gymKey(name));
    if (gymKey(currentGym.value) === gymKey(name)) currentGym.value = null;
    persistGyms();
  }
  function makeMainGym(name: string) {
    savedGyms.value = [name, ...gyms.value.filter((g) => gymKey(g) !== gymKey(name))];
    persistGyms();
  }
  /** Studio der laufenden Einheit (undefined in der Session = aktuelles Studio). */
  const sessionGym = computed(() => (session.value.gym !== undefined ? session.value.gym : currentGym.value));
  function setSessionGym(name: string | null) {
    session.value.gym = name;
    // Neue Einheiten merken sich das Studio für das nächste Mal; beim Bearbeiten alter Einheiten nicht
    if (!session.value.editing) { currentGym.value = name; persistGyms(); }
    ghostDraft.value = {};
    persistSession();
  }

  /** Rekord-Schlüssel: Maschinen, Kabel, unterstützte und Ausdauergeräte pro Studio, alles andere studioübergreifend. */
  const recordKeyOf = (s: WorkoutSet, w: Workout): string => {
    const key = exerciseKey(s);
    const ex = s.exerciseId != null ? exercisesById.value.get(s.exerciseId) : undefined;
    return isGymDependent(ex) ? `${key}@${gymKey(w.gym, mainGym.value)}` : key;
  };
  const recordKeyFor = (exerciseId: number, gym: string | null | undefined): string => {
    const ex = exercisesById.value.get(exerciseId);
    return isGymDependent(ex) ? `id:${exerciseId}@${gymKey(gym, mainGym.value)}` : `id:${exerciseId}`;
  };

  const records = computed(() => computeRecords(allWorkouts.value));
  /** Rekorde fair verglichen: an Maschinen nur im selben Studio. */
  const gymRecords = computed(() => computeRecords(allWorkouts.value, recordKeyOf));
  const prInfo = computed(() => detectPRs(allWorkouts.value, recordKeyOf));
  const usage = computed(() => usageCounts(allWorkouts.value));
  const clockDate = computed(() => new Date(clock.value));
  // Kraft-Ziele lesen Historie, Katalog und API über diese Quelle (kein Store-Import im Ziel-Store -> kein Typ-Zirkel)
  goalsStore.connect(() => ({
    userId: user.value?.userId ?? null, online: online.value, allWorkouts: allWorkouts.value,
    exercisesById: exercisesById.value, clockDate: clockDate.value, api,
  }));
  routinesStore.connect(() => ({ userId: user.value?.userId ?? null, online: online.value, clockDate: clockDate.value, api }));
  athleteStore.connect(() => ({ userId: user.value?.userId ?? null, online: online.value, clockDate: clockDate.value, api }));
  plannedStore.connect(() => ({
    userId: user.value?.userId ?? null, online: online.value, clockDate: clockDate.value, api,
    schedule: activeProgram.value ? { trainingDays: activeProgram.value.trainingDays ?? 0, matchDays: activeProgram.value.matchDays ?? 0 } : null,
    start: startPlannedSession,
  }));

  // ---------- Trainingspläne ----------
  // Übersetzte Plan-Texte (KI) für programName/dayName/noteText bereitstellen
  watch(programs, (list) => setPlanTranslations(list), { immediate: true });
  const activeProgram = computed(() => programs.value.find((p) => p.isActive) ?? null);
  const otherPrograms = computed(() => programs.value.filter((p) => !p.isActive));
  /** Tage, an denen eine Ersatz-Einheit den Plan-Tag ersetzt (der Plan zeigt dann den nächsten Tag). */
  const replacedDays = computed(() => new Set(plannedStore.items.filter((p) => p.replacesPlan && p.status !== 'skipped' && p.pending !== 'delete').map((p) => p.date)));
  const programInfo = computed(() => (activeProgram.value ? programStatus(activeProgram.value, allWorkouts.value, clockDate.value, replacedDays.value) : null));
  /** Überschrift zum nächsten Plan-Tag: "Сегодня по плану", "Завтра по плану", "Пт, 27 нояб. по плану" oder (Rotation) "Следующий день плана". */
  const nextPlanKicker = computed(() => {
    const info = programInfo.value;
    if (!info?.next || info.nextBy !== 'weekday' || !info.nextDate) return t('start.nextPlanDay');
    const days = calendarDaysBetween(clockDate.value.getTime(), info.nextDate);
    if (days <= 0) return t('start.planToday');
    if (days === 1) return t('start.planTomorrow');
    return t('start.planOn', { date: info.nextDate.toLocaleDateString(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short' }) });
  });
  /** Planwoche des aktiven Plans (über das Planende hinaus wird weitergezählt - Zyklen laufen weiter). */
  const planWeek = computed(() => programInfo.value?.week ?? 1);
  const isDeloadNow = computed(() => !!activeProgram.value && effectivePrescription({ exerciseId: 0, sets: 1 }, activeProgram.value, planWeek.value).deload);
  /** Vorgabe einer Übung des aktiven Plans für die aktuelle Woche (Wochen-Stufen, Zyklus, Entlastung). */
  function currentPrescription(px: ProgramExercise) {
    return effectivePrescription(px, activeProgram.value, planWeek.value);
  }
  const templateFilter = ref<'all' | 'Football' | 'Gym'>('all');
  const filteredTemplates = computed(() =>
    !onboardingStore.football ? templates.value.filter((tpl) => tpl.category !== 'Football')
    : templateFilter.value === 'all' ? templates.value : templates.value.filter((tpl) => (tpl.category ?? 'Gym') === templateFilter.value));
  const loadInfo = computed(() => loadStatus(allWorkouts.value, clockDate.value));
  const loadZone = computed(() => {
    const zone = loadInfo.value.zone;
    return { ...ZONE_INFO[zone], label: tDynamic(`plan.zones.${zone}.label`, ZONE_INFO[zone].label), advice: tDynamic(`plan.zones.${zone}.advice`, ZONE_INFO[zone].advice) };
  });
  const planTargets = computed(() => (session.value.plan?.targets ?? []).map((t) => ({ ...t, done: setsDone(t.exerciseId, session.value.sets) })));
  const planProgress = computed(() => {
    const t = planTargets.value;
    const total = t.reduce((sum, x) => sum + x.sets, 0);
    const done = t.reduce((sum, x) => sum + Math.min(x.done, x.sets), 0);
    return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
  });
  const exerciseGroups = computed(() => {
    const byCat = (cat: string) => exercises.value.filter((e) => e.category === cat).sort((a, b) => a.name.localeCompare(b.name));
    return [{ label: 'Gym', category: 'Gym', items: byCat('Gym') }, { label: 'Field', category: 'Football', items: byCat('Football') }];
  });

  const pendingCount = computed(() => queue.value.filter((q) => q.status === QueueStatus.Pending).length);
  const failedCount = computed(() => queue.value.filter((q) => q.status === QueueStatus.Failed).length);

  /** Favoriten und Wochenplan warten nur im Gerätespeicher - der Zähler macht Änderungen daran sichtbar. */
  const pendingMapsRev = ref(0);
  /** Alles außer Einheiten, was noch nicht beim Server ist (dieselben Listen wie countUnsent beim Abmelden). */
  const otherUnsent = computed((): number => {
    void pendingMapsRev.value;
    const lists: readonly (readonly { pending?: unknown }[])[] = [
      routinesStore.routines, plannedStore.items, goalsStore.goals, wellness.value, athleteStore.tests, athleteStore.daily, athleteStore.proteinEntries,
    ];
    return lists.reduce((n, list) => n + list.filter((x) => x.pending).length, 0)
      + exercises.value.filter((e) => isLocalExerciseId(e.id)).length
      + Object.keys(pendingFavorites()).length + Object.keys(pendingSchedules()).length
      + (onboardingStore.pending ? 1 : 0) + (consentStore.pending ? 1 : 0) + (useAiStore().profile.pending ? 1 : 0);
  });
  const unsentCount = computed(() => pendingCount.value + otherUnsent.value);
  /** Ein Haken ist meist nach Sekundenbruchteilen beim Server: Der Kopf meldet ihn erst, wenn er hängen bleibt. */
  const otherUnsentLate = ref(false);
  /** Anzahl für den Kopf. */
  const shownUnsent = computed(() => (online.value && !otherUnsentLate.value ? pendingCount.value : unsentCount.value));

  const syncState = computed(() => {
    if (!online.value) return { label: shownUnsent.value ? `${t('sync.offline')} · ${tn('sync.pending', shownUnsent.value)}` : t('sync.offline'), tone: 'red' };
    if (syncing.value) return { label: t('sync.syncing'), tone: 'blue' };
    if (failedCount.value) return { label: tn('sync.failed', failedCount.value), tone: 'red' };
    if (shownUnsent.value) return { label: tn('sync.pending', shownUnsent.value), tone: 'orange' };
    return { label: t('sync.synced'), tone: 'green' };
  });

  // ---------- Übungsliste ----------
  const categoryExercises = computed(() => exercises.value.filter((e) => e.category === area.value));
  const availableMuscleGroups = computed(() => [...new Set(categoryExercises.value.map((e) => e.muscleGroup || 'Other'))].sort());
  const allMuscleGroups = computed(() => [...new Set(exercises.value.map((e) => e.muscleGroup).filter((m): m is string => !!m))].sort());

  /**
   * Suchindex: offizielle Namen in ALLEN Sprachen + Synonyme/Slang + Muskelgruppen (normalisiert).
   * So findet "Bizepsmaschine", "становая" oder "latzug" die richtige Übung - egal, welche App-Sprache aktiv ist.
   */
  const searchIndex = computed(() => {
    const index = new Map<number, string[]>();
    for (const e of exercises.value) {
      const names = [e.name, trExerciseName(e)];
      if (!e.isCustom && e.id < 1000) for (const lang of SUPPORTED_LOCALES) names.push(textIn(lang, `exercises.${e.id}`) ?? '');
      const muscles = e.muscleGroup ? SUPPORTED_LOCALES.map((lang) => textIn(lang, `muscles.${e.muscleGroup}`) ?? '') : [];
      index.set(e.id, [...new Set([...names, ...(exerciseAliases[e.id] ?? []), e.muscleGroup ?? '', ...muscles].map(normalize).filter(Boolean))]);
    }
    return index;
  });

  /** Übungen nach Suchtreffer sortiert (bester zuerst). */
  function searchExercises(query: string, list: readonly Exercise[]): Exercise[] {
    if (!normalize(query)) return [...list];
    return list
      .map((e) => ({ e, score: matchScore(query, searchIndex.value.get(e.id) ?? [normalize(e.name)]) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.e);
  }

  const filteredExercises = computed(() => {
    const q = search.value.trim();
    let list = categoryExercises.value;
    if (q) list = searchExercises(q, list);
    if (muscleFilters.value.length) list = list.filter((e) => muscleFilters.value.includes(e.muscleGroup || 'Other'));
    if (homeOnly.value) list = list.filter(isHomeFriendly);

    const fav = (e: Exercise) => (favorites.value.includes(e.id) ? 1 : 0);
    const used = (e: Exercise) => usage.value.get(`id:${e.id}`) ?? 0;
    const last = (e: Exercise) => records.value.get(`id:${e.id}`)?.lastDate ?? '';
    const byName = (a: Exercise, b: Exercise) => trExerciseName(a).localeCompare(trExerciseName(b), intlLocale());
    const sorters: Record<SortMode, (a: Exercise, b: Exercise) => number> = {
      fav: (a, b) => fav(b) - fav(a) || byName(a, b),
      freq: (a, b) => used(b) - used(a) || byName(a, b),
      recent: (a, b) => String(last(b)).localeCompare(String(last(a))) || byName(a, b),
      az: byName,
      za: (a, b) => byName(b, a),
    };
    return q ? list : [...list].sort(sorters[sortMode.value] ?? byName);
  });

  const sortLabel = computed(() => tDynamic(`catalog.sort.${sortMode.value}`, sortOptions.find((o) => o.key === sortMode.value)?.label ?? ''));

  // ---------- Laufende Einheit ----------
  /** Eine Einheit läuft, sobald ein Satz geloggt ODER eine Übung hinzugefügt wurde. */
  const sessionActive = computed(() => session.value.sets.length > 0 || (session.value.order?.length ?? 0) > 0 || !!session.value.plan);
  const hasSets = computed(() => session.value.sets.length > 0);
  const isEditing = computed(() => !!session.value.editing);
  const finishLoad = computed(() => {
    const f = finishModal.value;
    return (f.sessionRpe ?? 0) > 0 && (f.durationMin ?? 0) > 0 ? Math.round(f.sessionRpe! * f.durationMin!) : 0;
  });
  /** Kalendertage zwischen zwei Zeitpunkten (Mo 23 Uhr -> Di 7 Uhr = 1 Tag), unabhängig von Sommerzeit. */
  const calendarDaysBetween = (from: number, to: Date) => {
    const a = new Date(from);
    return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
  };
  /** Offene Änderung behalten (Netz weg, Server kurz down 5xx/408/429) statt sie zu verwerfen? */
  const keepPending = (e: unknown) => isNetworkError(e) || (isApiError(e) && e.isRetryable);
  // ---------- Wochenplan + Erholung ----------
  /** Wochenplan offline ändern: lokal sofort, Server beim nächsten Sync (PUT ist idempotent). */
  const schedulePendingKey = () => keys.value?.schedulePending ?? null;
  const pendingSchedules = (): Record<number, Schedule> => { const k = schedulePendingKey(); return k ? readJson(k, {}) : {}; };
  const savePendingSchedules = (v: Record<number, Schedule>) => { const k = schedulePendingKey(); if (k) writeJson(k, v); pendingMapsRev.value += 1; };
  function applyPendingSchedules(list: TrainingProgram[]): TrainingProgram[] {
    const p = pendingSchedules();
    return list.map((x) => (p[x.id] ? { ...x, ...p[x.id] } : x));
  }
  async function pushPendingSchedules() {
    const client = api(); // einmal: gilt nur für dieses Konto
    for (const [id, sch] of Object.entries(pendingSchedules())) {
      try { await client.put(`/api/programs/${id}/schedule`, sch); } catch (e) { if (keepPending(e)) break; }
      // Erst nach der Antwort neu lesen: eine neuere Änderung in der Zwischenzeit nicht überschreiben
      const now = pendingSchedules();
      if (JSON.stringify(now[Number(id)]) === JSON.stringify(sch)) { delete now[Number(id)]; savePendingSchedules(now); }
    }
  }
  async function setSchedule(program: TrainingProgram, schedule: Schedule) {
    programs.value = programs.value.map((x) => (x.id === program.id ? { ...x, ...schedule } : x));
    if (keys.value) writeJson(keys.value.programs, programs.value);
    savePendingSchedules({ ...pendingSchedules(), [program.id]: schedule });
    await pushPendingSchedules();
  }

  /** Heute laut Wochenplan des aktiven Programms (null = kein Wochenplan). */
  const todayPlan = computed(() => {
    const p = activeProgram.value;
    if (!p || !hasSchedule(p)) return null;
    const today = clockDate.value;
    const kind = kindOf(p, weekdayOf(today));
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    return { kind, team: isTeamDay(p, weekdayOf(today)), nextTraining: kind === 'training' ? today : nextDayOf(p, 'training', tomorrow), nextTrainingAfterToday: nextDayOf(p, 'training', tomorrow), nextMatch: nextDayOf(p, 'match', today) };
  });

  /** Tage der Reha-Programme (Einheiten daraus belasten wenig). */
  const rehabDayIds = computed(() => new Set(programs.value.filter((p) => p.goal === 'Rehab').flatMap((p) => p.days.map((d) => d.id!))));
  const muscleOf = (id: number | null | undefined) => { const e = id != null ? exercisesById.value.get(id) : undefined; return { muscleGroup: e?.muscleGroup, trackingType: e?.trackingType }; };
  /** Erholungsstatus je Bereich aus den letzten Tagen. */
  const recovery = computed(() => recoveryStatus(allWorkouts.value, muscleOf, clockDate.value, rehabDayIds.value));
  /** Schätzung für die gerade laufende Einheit (im Abschluss-Dialog). */
  const sessionRecovery = computed(() => estimateRecovery(
    session.value.sets.map((x) => ({ ...x, ...muscleOf(x.exerciseId) })),
    { sessionRpe: finishModal.value.sessionRpe, durationMin: finishModal.value.durationMin, rehab: session.value.plan?.dayId != null && rehabDayIds.value.has(session.value.plan.dayId) },
  ));

  // ---------- Motivation ----------
  const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  /** Zeile auf dem Startbildschirm (null = keine, z. B. heute schon trainiert und nichts Besonderes). */
  const startLine = computed(() => {
    if (!settings.value.motivation) return '';
    const now = clockDate.value;
    const days = new Set(allWorkouts.value.map((w) => dayKey(new Date(String(w.date)))));
    const last = allWorkouts.value.reduce<number>((m, w) => Math.max(m, new Date(String(w.date)).getTime() || 0), 0);
    // Serie: Tage mit Einheit bis heute/gestern; geplante Ruhe- und Spieltage unterbrechen sie nicht
    const p = activeProgram.value;
    let streak = 0;
    for (let i = days.has(dayKey(now)) ? 0 : 1; i < 60; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      if (days.has(dayKey(d))) { streak += 1; continue; }
      if (p && hasSchedule(p) && kindOf(p, weekdayOf(d)) !== 'training') continue;
      break;
    }
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - weekdayOf(now));
    const weekCount = allWorkouts.value.filter((w) => new Date(String(w.date)) >= monday).length;
    const trig = startTrigger({
      now, name: user.value?.username, trainedToday: days.has(dayKey(now)),
      daysSinceLast: last ? calendarDaysBetween(last, now) : null,
      streak, weekCount, todayKind: todayPlan.value?.kind ?? null, rehabActive: p?.goal === 'Rehab',
    });
    return trig ? dailyLine(trig.key, trig.params, now) : '';
  });

  // ---------- Coach ----------
  const coach = computed(() => {
    const now = clockDate.value;
    const p = activeProgram.value;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const last = allWorkouts.value.reduce<number>((m, w) => Math.max(m, new Date(String(w.date)).getTime() || 0), 0);
    const next = programInfo.value?.next ?? null;
    const nextRegions = next ? regionsOf(next.exercises.map((x) => ({ region: regionOf(x.muscleGroup ?? exercisesById.value.get(x.exerciseId)?.muscleGroup, x.trackingType ?? exercisesById.value.get(x.exerciseId)?.trackingType), sets: x.sets }))) : [];
    return coachToday({
      now,
      todayKind: p && hasSchedule(p) ? kindOf(p, weekdayOf(now)) : null,
      tomorrowKind: p && hasSchedule(p) ? kindOf(p, weekdayOf(tomorrow)) : null,
      loadZone: loadInfo.value.zone,
      readiness: readinessToday.value,
      readinessLevel: readinessInfo.value?.level ?? null,
      recovery: recovery.value,
      daysSinceLast: last ? calendarDaysBetween(last, now) : null,
      // Doppeltag: erfasstes Mannschaftstraining "verbraucht" den eigenen Trainingstag nicht
      trainedToday: allWorkouts.value.some((w) => dayKey(new Date(String(w.date))) === dayKey(now)
        && (w.workoutType !== TEAM || !(p && hasSchedule(p) && kindOf(p, weekdayOf(now)) === 'training'))),
      rehab: p?.goal === 'Rehab',
      hasPlan: !!p,
      nextDay: p && next ? trDayName(p, next) : null,
      nextDayRegions: nextRegions,
      teamToday: !!p && isTeamDay(p, weekdayOf(now)) && !teamLoggedToday.value,
    });
  });

  /** Noch nie trainiert und kein Plan: der Startbildschirm zeigt nur den ersten Schritt. */
  const newcomer = computed(() => historyKnown.value && !allWorkouts.value.length && !activeProgram.value);

  /** "Plan für mich": Antworten -> passende Vorlagen + Wochenplan. */
  const planBuilder = ref<{ open: boolean; answers: PlanAnswers; busy: boolean }>({ open: false, answers: { focus: 'football', daysPerWeek: 3, matchDay: 6, level: 'Intermediate' }, busy: false });
  const planChoices = computed(() => recommendPlans(templates.value, planBuilder.value.answers));
  function openPlanBuilder() {
    const a = planBuilder.value.answers;
    const answers = answersFor(onboardingStore.sport, { ...a, focus: activeProgram.value?.goal === 'Rehab' ? 'rehab' : a.focus });
    planBuilder.value = { open: true, answers, busy: false };
  }
  async function startPlanChoice(template: ProgramTemplate) {
    const b = planBuilder.value;
    b.busy = true;
    try {
      // Abgebrochen/offline: Dialog offen lassen und den Wochenplan des bisherigen Programms nicht anfassen
      if (!(await startTemplate(template))) return;
      const p = activeProgram.value;
      if (p && p.templateKey === template.key) await setSchedule(p, scheduleFor(b.answers));
      b.open = false;
    } finally {
      b.busy = false;
    }
  }

  function prLine(set: { exerciseId: number; exerciseName?: string; trackingType?: string; weight?: number | null }): string {
    const name = trExerciseName(set.exerciseId, set.exerciseName);
    if (!settings.value.motivation || set.trackingType === TrackingType.Duration || !(set.weight && set.weight > 0)) return t('set.toast.record', { name });
    return eventLine('personalRecord', { exercise: name, weight: formatNumber(set.weight, 2) }) || t('set.toast.record', { name });
  }

  /** Zusammenfassung direkt nach dem Speichern: Motivation, Eckdaten, Erholung, nächstes Training. */
  const summary = ref<{ /** Allererste Einheit dieses Kontos. */ first: boolean; line: string; recovery: RecoveryEstimate; at: string; sets: number; volume: number; minutes: number | null; rpe: number | null } | null>(null);
  function closeSummary() { summary.value = null; }

  // Ganze Sekunden: der 500-ms-Takt ändert den Wert nur einmal pro Sekunde (weniger Re-Renders)
  const sessionElapsed = computed(() => (session.value.startedAt ? Math.max(0, Math.floor((now.value - new Date(session.value.startedAt).getTime()) / 1000)) : 0));
  const sessionGroups = computed(() => groupSetsByExercise(session.value.sets));
  const sessionSummary = computed(() => summarizeWorkout({ sets: session.value.sets }));

  // ---------- Satz-Dialog ----------
  const modalEx = computed(() => setModal.value.exercise);
  const modalType = computed<TrackingTypeValue>(() => modalEx.value?.trackingType ?? TrackingType.WeightReps);
  const modalKey = computed(() => (modalEx.value ? exerciseKey({ exerciseId: modalEx.value.id, exerciseName: modalEx.value.name }) : ''));
  const modalRecord = computed<ExerciseRecord | null>(() => (modalEx.value ? records.value.get(modalKey.value) ?? null : null));
  const modalPrevious = computed(() => (modalEx.value ? lastSetFor(allWorkouts.value, modalKey.value) : null));
  const modalSessionSets = computed(() => session.value.sets.filter((s) => s.exerciseId === modalEx.value?.id));
  const modalTarget = computed(() => planTargetFor(modalEx.value?.id));
  const modalE1RM = computed(() => epley1RM(setModal.value.weight, setModal.value.reps));
  const modalIntensity = computed(() => {
    const pr = modalRecord.value?.maxWeight?.value ?? 0;
    return pr > 0 && setModal.value.weight > 0 ? Math.round((setModal.value.weight / pr) * 100) : 0;
  });
  const modalZone = computed(() => trainingZone(setModal.value.reps));
  const modalSpeed = computed(() => setSpeed({ distance: setModal.value.distance, time: setModal.value.time }));
  const modalSpeedVsBest = computed(() => {
    const best = modalRecord.value?.topSpeed?.value ?? 0;
    return best > 0 && modalSpeed.value > 0 ? Math.round((modalSpeed.value / best) * 100) : 0;
  });
  const modalIsNewPR = computed(() => {
    const r = modalRecord.value;
    if (!r || setModal.value.isWarmup) return false;
    if (modalType.value === TrackingType.WeightReps) return (r.maxWeight?.value ?? 0) > 0 && setModal.value.weight > r.maxWeight!.value;
    if (modalType.value === TrackingType.DistanceTime) return (r.topSpeed?.value ?? 0) > 0 && modalSpeed.value > r.topSpeed!.value;
    if (modalType.value === TrackingType.Duration) return bestHold(r, setModal.value.weight) > 0 && setModal.value.time > bestHold(r, setModal.value.weight);
    return (r.longest?.value ?? 0) > 0 && setModal.value.time > r.longest!.value;
  });

  // ---------- Pausentimer ----------
  const timerActive = computed(() => !!timer.value.endAt);
  const timerLeft = computed(() => (timer.value.endAt ? Math.max(0, Math.ceil((timer.value.endAt - now.value) / 1000)) : 0));
  const timerProgress = computed(() => (timer.value.duration ? Math.min(1, timerLeft.value / timer.value.duration) : 0));

  // ---------- Auswertungen ----------
  const weekly = computed(() => weeklyTotals(allWorkouts.value, 12, clockDate.value));
  const kpis = computed(() => {
    const weeks = weekly.value;
    const current = weeks[weeks.length - 1] ?? { volume: 0, sessions: 0, distance: 0 };
    const previous = weeks[weeks.length - 2] ?? { volume: 0, sessions: 0, distance: 0 };
    return {
      sessions: current.sessions,
      sessionsPrev: previous.sessions,
      volume: current.volume,
      volumeChange: percentChange(current.volume, previous.volume),
      distance: current.distance,
      streak: weekStreak(allWorkouts.value, clockDate.value),
      total: allWorkouts.value.length,
    };
  });
  const muscleSplit = computed(() => muscleDistribution(allWorkouts.value, 30, clockDate.value).slice(0, 8));
  const recentPRs = computed(() => prInfo.value.events.slice(0, 6));

  const filteredHistory = computed(() =>
    historyFilter.value === 'all' ? allWorkouts.value : allWorkouts.value.filter((w) => w.workoutType === historyFilter.value));
  const visibleHistory = computed(() => filteredHistory.value.slice(0, historyLimit.value));

  const progressOptions = computed(() => [...records.value.values()].filter((r) => r.sessions > 0).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')));
  const progressRecord = computed(() => records.value.get(progress.value.key) ?? null);
  const progressMetrics = computed<MetricOption[]>(() => metricsFor(progressRecord.value?.trackingType, (progressRecord.value?.maxWeight?.value ?? 0) > 0, !!progressRecord.value?.isAssisted));
  const progressMetric = computed<MetricOption>(() => progressMetrics.value.find((m) => m.key === progress.value.metric) ?? progressMetrics.value[0]);
  const progressSeries = computed(() => (progressRecord.value ? exerciseSeries(allWorkouts.value, progress.value.key, progressMetric.value.key) : []));
  const progressDelta = computed(() => {
    const s = progressSeries.value;
    if (s.length < 2) return null;
    const change = percentChange(s[s.length - 1].value, s[0].value);
    return progressMetric.value.lowerIsBetter && change !== null ? -change : change;
  });

  /** Rekorde für die Liste: an Maschinen pro Studio (mit Studio-Namen, sobald es mehr als eines gibt). */
  const recordList = computed(() => {
    const names = new Map(gyms.value.map((g) => [gymKey(g), g]));
    return [...gymRecords.value.entries()]
      .map(([key, r]) => {
        const at = key.indexOf('@');
        return { ...r, gym: at >= 0 && gyms.value.length > 1 ? names.get(key.slice(at + 1)) ?? null : null };
      })
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || (a.gym ?? '').localeCompare(b.gym ?? ''));
  });
  const heatmap = computed(() => activityHeatmap(allWorkouts.value, 26, clockDate.value, intlLocale()));
  const selectedDayWorkouts = computed(() => (selectedDay.value ? allWorkouts.value.filter((w) => dateKey(w.date) === selectedDay.value) : []));
  const activeDaysLast30 = computed(() => {
    const since = clock.value - 30 * 86_400_000;
    return new Set(allWorkouts.value.filter((w) => new Date(w.date).getTime() >= since).map((w) => dateKey(w.date))).size;
  });

  // =====================================================================
  // Auth
  // =====================================================================
  // Eine Instanz für die ganze App: gleichzeitige 401 teilen sich genau einen Refresh.
  /** Zählt An- und Abmeldungen: Anfragen eines früheren Kontos erkennen sich daran als veraltet. */
  let accountEpoch = 0;
  /** In einem anderen Tab ist inzwischen ein anderes Konto angemeldet (Cookies und Speicher teilen sich alle Tabs). */
  function otherTabSwitched(): boolean {
    const id = user.value?.userId;
    const stored = id ? readJson<AuthUser>(Keys.user)?.userId : null;
    return !!stored && stored !== id;
  }
  // NaN ist auch sich selbst ungleich: Nach dem Wechsel im anderen Tab geht von hier keine Anfrage mehr raus
  const account = () => (otherTabSwitched() ? NaN : accountEpoch);
  const client = createApi({
    account,
    onUnauthorized: () => handleUnauthorized(),
    getLegacyToken: readLegacyToken,
    onLegacyTokenUsed: removeLegacyToken,
  });
  /** Gilt für das jetzt angemeldete Konto; in Schleifen einmal vorher holen (siehe forAccount). */
  function api(): Api { return forAccount(client, account); }

  async function submitAuth() {
    authError.value = '';
    authNotice.value = '';
    authFields.value = {};
    const f = authForm.value;
    const username = f.username.trim();
    const mode = authMode.value;

    // Clientseitige Vorprüfung (der Server prüft trotzdem)
    if (mode === 'forgot') {
      if (!f.login.trim()) { authError.value = t('auth.errors.loginRequired'); return; }
    } else if (mode === 'reset') {
      if (f.newPassword.length < 8) { authFields.value = { newPassword: [t('auth.errors.passwordShort')] }; return; }
    } else {
      if (!username) { authError.value = t('auth.errors.usernameRequired'); return; }
      if (mode === 'recover') {
        if (!f.code.trim()) { authFields.value = { code: [t('auth.errors.codeRequired')] }; return; }
        if (f.newPassword.length < 8) { authFields.value = { newPassword: [t('auth.errors.passwordShort')] }; return; }
      } else if (!f.password) {
        authError.value = t('auth.errors.credentialsRequired');
        return;
      } else if (mode === 'register' && f.password.length < 8) {
        authFields.value = { password: [t('auth.errors.passwordShort')] };
        return;
      } else if (mode === 'register' && !f.consent) {
        authFields.value = { consent: [t('consent.health.required')] };
        return;
      }
    }

    // Vor dem Warten festhalten: gesendet wird, was beim Antippen im Formular stand
    const request: Record<AuthMode, [string, unknown]> = {
      login: ['/api/auth/login', { username, password: f.password }],
      register: ['/api/auth/register', { username, password: f.password, healthConsent: CONSENT_VERSION }],
      recover: ['/api/auth/recover', { username, code: f.code, newPassword: f.newPassword }],
      reset: ['/api/auth/reset-password', { token: resetToken.value, newPassword: f.newPassword }],
      forgot: ['/api/auth/forgot-password', { login: f.login.trim() }],
    };
    const [path, body] = request[mode];

    authBusy.value = true;
    try {
      await serverReady();
      if (authMode.value !== mode) return; // während des Wartens ein anderes Formular geöffnet
      if (mode === 'forgot') {
        await api().post(path, body);
        authNotice.value = t('auth.notice.resetSent');
        return;
      }
      const result = await api().post<AuthResult>(path, body);
      if (result.recoveryCodes?.length) recoveryCodes.value = result.recoveryCodes;
      if (mode === 'register') {
        markNewcomer(result.userId);
        // Protein und Fachbegriffe sind für Neulinge ein Extra: einschaltbar in den Einstellungen
        settings.value.showProtein = false;
        settings.value.expertTerms = false;
      }
      await completeSignIn({ userId: result.userId, username: result.username }, {
        login: t('auth.toast.login', { name: result.username }),
        register: t('auth.toast.register', { name: result.username }),
        recover: t('auth.toast.recover'),
        reset: t('auth.toast.reset'),
        forgot: '',
      }[mode]);
    } catch (e) {
      if (authMode.value !== mode) return;
      authError.value = isNetworkError(e) ? t('auth.errors.offline') : isApiError(e) && e.message === 'server_asleep' ? t('auth.errors.serverAsleep') : errorMessage(e);
      authFields.value = isApiError(e) ? e.fields : {};
    } finally {
      authBusy.value = false;
    }
  }

  async function completeSignIn(signedIn: AuthUser, message: string) {
    setAuth(signedIn);
    authForm.value = { username: '', password: '', code: '', newPassword: '', login: '', consent: false };
    resetToken.value = null;
    authMode.value = 'login';
    hydrate();
    // Bei den Start-Fragen läge der Gruß genau über "Zurück" und "Überspringen"
    if (!onboardingStore.open) toast(message, 'success');
    authBusy.value = false; // angemeldet: das Laden der Daten gehört nicht mehr zum Formular
    await refreshAll();
  }

  function setAuthMode(mode: AuthMode) {
    authMode.value = mode;
    authError.value = '';
    authNotice.value = '';
    authFields.value = {};
  }

  function toggleAuthMode() { setAuthMode(authMode.value === 'login' ? 'register' : 'login'); }

  /** Antwortet unsere API? Die Anfrage braucht keine Anmeldung und zählt nicht als Anmeldeversuch. */
  async function probeServer() {
    const options = await client.get<{ emailEnabled: boolean } | null>('/api/auth/options');
    if (typeof options?.emailEnabled !== 'boolean') throw new Error('not our API'); // Ladeseite des Hosters
    authOptions.value = options;
  }
  let waking: Promise<void> | null = null;
  /** Wartet auf den Server; gleichzeitige Aufrufer teilen sich einen Durchlauf. */
  function wakeServer(): Promise<void> {
    waking ??= waitForServer(probeServer).finally(() => { waking = null; });
    return waking;
  }
  /** Wie wakeServer, mit Hinweis auf dem Anmeldebildschirm, sobald es länger dauert als eine normale Antwort. */
  async function serverReady() {
    const hint = setTimeout(() => { serverWaking.value = true; }, 2_500);
    try { await wakeServer(); } finally { clearTimeout(hint); serverWaking.value = false; }
  }

  /** Beim Öffnen des Anmeldebildschirms: weckt den Server schon, während jemand Name und Passwort eingibt. */
  async function loadAuthOptions() {
    try { await wakeServer(); } catch { /* offline: ohne E-Mail-Option */ }
  }

  function fieldError(field: string): string {
    const entry = Object.entries(authFields.value).find(([k]) => k.toLowerCase() === field);
    return entry ? entry[1][0] : '';
  }

  function setAuth(newUser: AuthUser) {
    accountEpoch += 1;
    user.value = newUser;
    writeJson(Keys.user, newUser);
  }

  /** Beim Start: Sitzung erneuern (gleitende 30 Tage). Offline bleibt man angemeldet und arbeitet lokal. */
  async function refreshSession({ retry = true } = {}): Promise<void> {
    try {
      if (await client.refreshSession()) markOnline();
      else handleUnauthorized();
    } catch (e) {
      if (isNetworkError(e)) online.value = false;
      if (!retry || !keepPending(e)) return;
      // Server schläft noch: einmal warten und die Daten dann doch laden (sonst bliebe bis zum nächsten Start der alte Stand)
      const epoch = accountEpoch;
      try { await wakeServer(); } catch { return; }
      if (epoch === accountEpoch) await refreshSession({ retry: false });
    }
  }

  function handleUnauthorized() {
    if (!user.value) return;
    toast(t('auth.errors.sessionExpired'), 'error');
    clearAuth();
  }

  async function logout() {
    const unsent = keys.value ? countUnsent(keys.value) : 0;
    if (unsent) {
      const ok = await confirm({
        title: t('settings.confirm.unsyncedTitle'),
        message: tn('settings.confirm.unsyncedMessage', unsent),
        confirmText: t('settings.confirm.logout'),
      });
      if (!ok) return;
    }
    settingsOpen.value = false;
    // App: Refresh-Token im Body (keine Cookies)
    const body = isNative() ? { refreshToken: nativeSession.refreshToken } : undefined;
    try { await api().post('/api/auth/logout', body); } catch { /* offline: Cookies laufen ab, Server-Sitzung bleibt bis dahin */ }
    clearAuth();
  }

  function clearAuth() {
    accountEpoch += 1;
    // Kopien vom Gerät entfernen (geteilte Geräte); nicht Gesendetes + laufende Einheit bleiben für dieses Konto erhalten.
    const k = keys.value;
    if (k) {
      remove(k.history);
      remove(k.historyToken);
      remove(k.favorites);
      remove(k.programs);
      keepOnlyUnsent(k);
      remove(k.aiChat); // Gespräche mit dem KI-Coach sind privat (geteilte Geräte)
      remove(k.aiAnalysis);
      remove(k.aiMemory); // Gedächtnis des Coachs: Kopie auf dem Gerät (das Original bleibt im Konto)
    }
    goalsStore.clear();
    routinesStore.clear();
    plannedStore.clear();
    athleteStore.clear();
    onboardingStore.clear();
    consentStore.clear();
    removeLegacyToken();
    void nativeSession.clear();
    remove(Keys.user);
    user.value = null;
    recoveryCodes.value = null;
    wellness.value = [];
    exercises.value = [];
    history.value = [];
    favorites.value = [];
    programs.value = [];
    templates.value = [];
    queue.value = [];
    session.value = EMPTY_SESSION();
    timer.value = { endAt: null, duration: 0 };
    profile.value = null;
    tab.value = 'Home';
    area.value = 'Gym';
    closeAllLayers();
  }

  // =====================================================================
  // Daten laden / Cache
  // =====================================================================
  function hydrate() {
    const k = keys.value!;
    exercises.value = readJson<Exercise[]>(k.exercises, []);
    history.value = readJson<Workout[]>(k.history, []);
    favorites.value = readJson<number[]>(k.favorites, []);
    queue.value = readJson<QueueEntry[]>(k.queue, []);
    session.value = { ...EMPTY_SESSION(), ...readJson<Partial<Session>>(k.session, {}) };
    timer.value = readJson<Timer>(k.timer, { endAt: null, duration: 0 });
    programs.value = readJson<TrainingProgram[]>(k.programs, []);
    templates.value = readJson<ProgramTemplate[]>(k.templates, []);
    wellness.value = readJson<WellnessEntry[]>(k.wellness, []);
    for (const store of [goalsStore, routinesStore, plannedStore, athleteStore]) store.hydrate();
    historyKnown.value = readJson<Workout[] | null>(k.history, null) !== null;
    migrateLegacyStorage();
    onboardingStore.hydrate();
    consentStore.hydrate();
  }

  /** Übernimmt Daten aus v2 (globale Schlüssel ohne Nutzerbezug). */
  function migrateLegacyStorage() {
    const legacyQueue = readJson<Parameters<typeof migrateLegacyQueue>[0]>(Keys.legacyQueue);
    if (Array.isArray(legacyQueue)) {
      const migrated = migrateLegacyQueue(legacyQueue, newClientId);
      if (migrated.length) queue.value = [...queue.value, ...migrated];
      remove(Keys.legacyQueue);
      persistQueue();
    }
    const legacySets = readJson<(WorkoutSet & { exerciseId: number })[]>(Keys.legacySets);
    if (Array.isArray(legacySets)) {
      if (!session.value.sets.length && legacySets.length) {
        session.value = {
          ...EMPTY_SESSION(),
          startedAt: new Date().toISOString(),
          sets: legacySets.map((s) => ({ ...s, exerciseName: s.exerciseName ?? s.name ?? '?', trackingType: trackingOf(s) })),
        };
        persistSession();
      }
      remove(Keys.legacySets);
    }
  }

  async function refreshAll({ refreshToken: refresh = false } = {}) {
    if (!isAuthenticated.value) return;
    if (refresh) await refreshSession();
    if (!isAuthenticated.value) return;
    // Offline angelegte Übungen zuerst zum Server - Favoriten und Ziele können sonst noch auf lokale IDs zeigen
    const exercisesReady = (async () => { await loadExercises(); await pushLocalExercises(); })();
    await Promise.allSettled([exercisesReady, loadPrograms(), loadTemplates(), loadWellness()]);
    await Promise.allSettled([loadFavorites(), goalsStore.load(), routinesStore.load(), plannedStore.load(), athleteStore.load(), onboardingStore.load(), consentStore.load()]);
    await syncNow({ reload: false });
    await loadHistory();
  }

  async function loadExercises() {
    loadingExercises.value = !exercises.value.length;
    try {
      // Noch nicht synchronisierte eigene Übungen (offline angelegt) behalten
      exercises.value = mergeExercises(await api().get<Exercise[]>('/api/exercises'), exercises.value);
      writeJson(keys.value!.exercises, exercises.value);
      markOnline();
      enrichSession();
    } catch (e) {
      if (isNetworkError(e)) online.value = false;
    } finally {
      loadingExercises.value = false;
    }
  }

  /**
   * Delta-Sync: beim ersten Mal die komplette Historie (seitenweise), danach nur Änderungen seit dem letzten Abgleich.
   * Bei ungültigem Token (z. B. nach einem Server-Reset) einmal komplett neu laden.
   */
  async function loadHistory({ full = false } = {}): Promise<boolean> {
    if (!isAuthenticated.value) return false;
    const k = keys.value!;
    loadingHistory.value = !history.value.length;
    const since = full || !history.value.length ? null : readJson<string>(k.historyToken);
    try {
      const changes = await fetchChanges(api(), since);
      if (!isAuthenticated.value || keys.value?.history !== k.history) return false; // inzwischen abgemeldet / Konto gewechselt
      history.value = since ? mergeChanges(history.value, changes) : sortHistory(changes.workouts);
      // Passt der Verlauf nicht in den Speicher, darf auch der Token nicht bleiben: Sonst fehlten nach einem Neustart Einheiten
      writeJson(k.historyToken, writeJson(k.history, history.value) ? changes.token : null);
      historyKnown.value = true;
      markOnline();
      return true;
    } catch (e) {
      if (isNetworkError(e)) online.value = false;
      if (since && isApiError(e) && e.status === 400) return loadHistory({ full: true });
      return false;
    } finally {
      loadingHistory.value = false;
    }
  }

  async function loadPrograms() {
    if (!isAuthenticated.value) return;
    loadingPrograms.value = !programs.value.length;
    try {
      await pushPendingSchedules();
      programs.value = applyPendingSchedules(await api().get<TrainingProgram[]>('/api/programs'));
      writeJson(keys.value!.programs, programs.value);
    } catch (e) {
      if (isNetworkError(e)) online.value = false;
    } finally {
      loadingPrograms.value = false;
    }
  }

  async function loadTemplates() {
    try {
      templates.value = await api().get<ProgramTemplate[]>('/api/programs/templates');
      writeJson(keys.value!.templates, templates.value);
    } catch { /* Vorlagen sind optional */ }
  }

  async function loadFavorites() {
    try {
      await pushPendingFavorites();
      const server = await api().get<number[]>('/api/favorites');
      // Offline angelegte (lokale) Favoriten behalten, bis ihre Übung synchronisiert ist
      favorites.value = [...server, ...favorites.value.filter((id) => isLocalExerciseId(id) && !server.includes(id))];
      writeJson(keys.value!.favorites, favorites.value);
    } catch (e) {
      if (isNetworkError(e)) online.value = false;
    }
  }

  async function loadProfile() {
    if (!online.value) return;
    try { profile.value = await api().get<Profile>('/api/auth/me'); } catch { /* optional */ }
  }

  /**
   * Schreiben, was es nur auf diesem Gerät gibt. Ist der Speicher voll, weichen Kopien, die der Server jederzeit neu liefert.
   * false = liegt NICHT auf dem Gerät.
   */
  function writeVital(key: string, value: unknown): boolean {
    if (writeJson(key, value)) return true;
    const k = keys.value!;
    for (const copies of [[k.templates], [k.historyToken, k.history]]) {
      copies.forEach(remove);
      if (writeJson(key, value)) return true;
    }
    return false;
  }
  function persistQueue(): boolean { return !!keys.value && writeVital(keys.value.queue, queue.value); }
  function persistSession() {
    const s = session.value;
    if (keys.value) writeVital(keys.value.session, s.sets.length || s.order?.length || s.plan || s.editing ? s : null);
  }
  function persistTimer() {
    if (keys.value) writeJson(keys.value.timer, timer.value.endAt ? timer.value : null);
    // App: Mitteilung zum Pausenende (kommt auch bei gesperrtem iPhone)
    void scheduleRestNotification(timer.value.endAt, { title: t('timer.notification.title'), body: t('timer.notification.body') });
  }

  // =====================================================================
  // Synchronisation
  // =====================================================================
  // Sperre gegen parallele Läufe - aber mit Ablaufzeit: Hängt ein Lauf (iOS friert die WebView mitten im Request ein),
  // darf er die Queue nicht für immer blockieren. Ein neuerer Lauf übernimmt; das Ergebnis des alten wird verworfen.
  // Doppelte Sendungen sind harmlos: Der Server erkennt dieselbe clientId wieder.
  let syncRun = 0;
  let syncStartedAt = 0;

  /**
   * Offline angelegte eigene Übungen beim Server anlegen und alle Verweise auf die echte ID umschreiben.
   * Liefert false, solange noch lokale Übungen übrig sind (dann warten Einheiten mit ihnen in der Schlange).
   */
  let pushingExercises: Promise<boolean> | null = null;
  function pushLocalExercises(): Promise<boolean> {
    pushingExercises ??= (async () => {
      const local = exercises.value.filter((e) => isLocalExerciseId(e.id));
      if (!local.length) return true;
      const mapping = new Map<number, number>();
      const client = api();
      const epoch = accountEpoch;
      for (const ex of local) {
        try {
          const created = await client.post<Exercise>('/api/exercises', { name: ex.name, category: ex.category, muscleGroup: ex.muscleGroup || null, trackingType: ex.trackingType, isAssisted: !!ex.isAssisted, perSide: !!ex.perSide });
          mapping.set(ex.id, created.id);
          exercises.value = exercises.value.map((e) => (e.id === ex.id ? created : e));
        } catch (e) {
          if (epoch !== accountEpoch) return false; // abgemeldet: bleibt für das alte Konto auf dem Gerät
          if (isNetworkError(e)) { online.value = false; break; }
          // Name schon vergeben (z. B. auf einem anderen Gerät angelegt): die vorhandene Übung übernehmen
          const sameName = (list: readonly Exercise[]) => list.find((x) => !isLocalExerciseId(x.id) && x.name.toLowerCase() === ex.name.toLowerCase());
          let same = sameName(exercises.value);
          if (!same) {
            try { same = sameName(await client.get<Exercise[]>('/api/exercises')); } catch { /* nächster Versuch beim nächsten Sync */ }
          }
          if (same) {
            const match = same;
            mapping.set(ex.id, match.id);
            exercises.value = [...exercises.value.filter((x) => x.id !== ex.id && x.id !== match.id), match];
          } else console.warn('[exercises] offline exercise rejected', e);
        }
      }
      if (mapping.size && epoch === accountEpoch) applyExerciseMapping(mapping);
      return !exercises.value.some((e) => isLocalExerciseId(e.id));
    })().finally(() => { pushingExercises = null; });
    return pushingExercises;
  }

  function applyExerciseMapping(m: Map<number, number>) {
    const s = session.value;
    s.sets = remapSets(s.sets, m);
    s.order = remapIds(s.order, m);
    s.done = remapIds(s.done, m);
    s.templates = remapKeys(s.templates, m);
    if (s.plan?.targets) s.plan.targets = s.plan.targets.map((x) => ({ ...x, exerciseId: m.get(x.exerciseId) ?? x.exerciseId }));
    ghostDraft.value = remapKeys(ghostDraft.value, m) ?? {};
    queue.value = remapQueue(queue.value, m);
    favorites.value = remapIds(favorites.value, m) ?? [];
    const fav = pendingFavorites();
    if (Object.keys(fav).some((k) => m.has(Number(k)))) setPendingFavorites(Object.fromEntries(Object.entries(fav).map(([k, v]) => [String(m.get(Number(k)) ?? k), v])));
    goalsStore.remapExercises(m);
    // Offene Dialoge/Timer, die noch die lokale ID halten (sonst würde z. B. "Speichern" mit der alten ID senden)
    const mapId = (id: number) => m.get(id) ?? id;
    const sm = setModal.value;
    if (sm.exercise && m.has(sm.exercise.id)) sm.exercise = exercisesById.value.get(mapId(sm.exercise.id)) ?? { ...sm.exercise, id: mapId(sm.exercise.id) };
    if (holdTimer.value) holdTimer.value = { ...holdTimer.value, exerciseId: mapId(holdTimer.value.exerciseId) };
    if (rpePrompt.value) rpePrompt.value = { ...rpePrompt.value, exerciseId: mapId(rpePrompt.value.exerciseId) };
    if (exerciseInfo.value) exerciseInfo.value = { ...exerciseInfo.value, id: mapId(exerciseInfo.value.id) };
    picker.value.selected = picker.value.selected.map(mapId);
    if (picker.value.replaceFor != null) picker.value.replaceFor = mapId(picker.value.replaceFor);
    if (keys.value) {
      writeJson(keys.value.exercises, exercises.value);
      writeJson(keys.value.favorites, favorites.value);
    }
    persistQueue();
    persistSession();
  }

  async function syncNow({ reload = true } = {}) {
    if (!isAuthenticated.value || !queue.value.some((q) => q.status === QueueStatus.Pending)) return;
    // Einheiten mit offline angelegten Übungen erst senden, wenn die Übungen beim Server sind
    if (queueHasLocalExercises(queue.value) && !(await pushLocalExercises())) return;
    if (syncing.value && Date.now() - syncStartedAt < SYNC_LOCK_MS) return;
    const run = ++syncRun;
    syncing.value = true;
    syncStartedAt = Date.now();
    const before = queue.value;
    try {
      const client = api();
      const result = await syncQueue(before, async (payload, entry) => {
        if (isUpdate(entry)) return client.put(`/api/workouts/${entry.workoutId}`, payload);
        const res = await client.post<{ workoutId: number; duplicate: boolean }>('/api/workouts', payload);
        // Schon gespeichert (erster Versuch kam an, die Antwort nicht) - inzwischen offline bearbeitet?
        // Dann den aktuellen Stand nachschieben, sonst ginge die Änderung verloren (PUT ist idempotent).
        if (res?.duplicate && res.workoutId) await client.put(`/api/workouts/${res.workoutId}`, payload);
        return res;
      });
      if (run !== syncRun || !isAuthenticated.value) return;
      // Zusammenführen nach clientId gegen den AKTUELLEN Stand: während des Syncs verworfene Einträge bleiben weg,
      // neu hinzugekommene oder ersetzte (bearbeitet, "erneut versuchen") bleiben in ihrer neuen Fassung.
      const resultById = new Map(result.queue.map((q) => [q.clientId, q]));
      const syncedEntries = before.filter((q) => !resultById.has(q.clientId));
      const changedDuringSync = queue.value.filter((q) => !before.includes(q));
      queue.value = queue.value.flatMap((q) => (before.includes(q) ? (resultById.has(q.clientId) ? [resultById.get(q.clientId)!] : []) : [q]));
      persistQueue();
      if (changedDuringSync.some((q) => q.status === QueueStatus.Pending)) queueMicrotask(() => { void syncNow({ reload }); });

      if (result.synced > 0) markOnline();
      if (result.stoppedBy === 'network') online.value = false;
      if (result.stoppedBy === 'auth') handleUnauthorized();
      const newlyFailed = result.queue.filter((q) => q.status === QueueStatus.Failed && !before.find((b) => b.clientId === q.clientId && b.status === QueueStatus.Failed));
      if (newlyFailed.length) toast(tn('finish.toast.rejected', newlyFailed.length, { error: newlyFailed[0].error ?? '' }), 'error');

      if (result.synced > 0) {
        const loaded = reload ? await loadHistory() : true;
        if (!loaded) {
          // Historie konnte nicht neu geladen werden - synchronisierte Einheiten trotzdem anzeigen.
          history.value = [...queueAsWorkouts(syncedEntries).map((w) => ({ ...w, pending: false })), ...history.value];
        }
      }
    } finally {
      if (run === syncRun) syncing.value = false;
    }
  }

  /**
   * Offene Einheiten bei jeder Gelegenheit senden. Bewusst NICHT an online.value gekoppelt: Das Flag kann nach
   * einem einzelnen Fehler (Funkloch im Gym) auf false stehen bleiben, ohne dass der Browser je ein 'online'-Event schickt.
   * Ein Versuch ohne Netz scheitert sofort und kostet nichts.
   */
  function kickSync() {
    if (!isAuthenticated.value) return;
    if (Object.keys(pendingFavorites()).length) void pushPendingFavorites();
    if (exercises.value.some((e) => isLocalExerciseId(e.id))) void pushLocalExercises().then(() => { if (pendingCount.value) void syncNow(); });
    else if (pendingCount.value) void syncNow();
    // Ohne Ausstehendes senden die Stores nichts
    for (const store of [routinesStore, plannedStore, goalsStore, athleteStore, onboardingStore, consentStore]) void store.pushPending();
    void pushPendingWellness();
    if (Object.keys(pendingSchedules()).length) void pushPendingSchedules();
    if (useAiStore().profile.pending) void useAiStore().loadProfile();
  }

  /** "Jetzt synchronisieren": alles Ausstehende, nicht nur Einheiten. Gilt das Gerät als offline, erst neu verbinden. */
  function syncAll() {
    if (online.value) kickSync();
    else void refreshAll();
  }

  /** Läuft gerade ein Speichern, das der volle Gerätespeicher vom Server abhängig macht? (Knöpfe sperren) */
  const storing = ref(false);
  /**
   * Neuen Stand der Warteschlange sichern. false = liegt weder auf dem Gerät noch beim Server; die Warteschlange ist dann
   * wieder wie vorher, und der Aufrufer darf die Eingaben nicht verwerfen.
   */
  async function sendUnstored(saved: QueueEntry, before: readonly QueueEntry[]): Promise<boolean> {
    const epoch = accountEpoch;
    storing.value = true;
    try {
      await syncNow();
      if (epoch !== accountEpoch) return false;
      if (!queue.value.some((q) => q.clientId === saved.clientId)) return true;
      const old = before.filter((q) => q.clientId === saved.clientId || (isUpdate(saved) && isUpdate(q) && q.workoutId === saved.workoutId));
      queue.value = [...queue.value.filter((q) => q.clientId !== saved.clientId), ...old];
      persistQueue();
      return false;
    } finally {
      storing.value = false;
    }
  }

  /**
   * Nach dem Speichern senden und ehrlich melden, wo die Einheit liegt: "gespeichert" erst, wenn der Server sie hat.
   * Scheitert das Senden (Funkloch), heißt es "auf dem Gerät gespeichert, wird automatisch synchronisiert".
   */
  async function syncAndAnnounce(clientId: string, savedMessage: string, offlineMessage: string) {
    if (!online.value) {
      toast(offlineMessage, 'success');
      await syncNow();
      return;
    }
    await syncNow();
    const entry = queue.value.find((q) => q.clientId === clientId);
    if (!entry) { if (savedMessage) toast(savedMessage, 'success'); }
    else if (entry.status === QueueStatus.Pending) toast(offlineMessage, 'info');
    // Failed: syncNow hat die Ablehnung bereits gemeldet.
  }

  async function retryEntry(workout: Workout) {
    queue.value = queue.value.map((q) => (q.clientId === workout.clientId ? { ...q, status: QueueStatus.Pending, error: null } : q));
    persistQueue();
    await syncNow();
  }

  // =====================================================================
  // Favoriten / Übungsliste
  // =====================================================================
  /** Favoriten-Änderungen ohne Netz: lokal sofort, an den Server beim nächsten Sync (letzter Stand je Übung zählt). */
  const favoritesPendingKey = () => keys.value?.favoritesPending ?? null;
  function pendingFavorites(): Record<number, 'add' | 'remove'> { const k = favoritesPendingKey(); return k ? readJson(k, {}) : {}; }
  function setPendingFavorites(v: Record<number, 'add' | 'remove'>) { const k = favoritesPendingKey(); if (k) writeJson(k, v); pendingMapsRev.value += 1; }

  async function pushPendingFavorites() {
    const client = api(); // einmal: gilt nur für dieses Konto
    for (const [id, op] of Object.entries(pendingFavorites())) {
      if (isLocalExerciseId(Number(id))) continue;
      try {
        if (op === 'remove') await client.del(`/api/favorites/${id}`);
        else await client.post(`/api/favorites/${id}`);
      } catch (e) {
        if (keepPending(e)) break;
      }
      const now = pendingFavorites();
      if (now[Number(id)] === op) { delete now[Number(id)]; setPendingFavorites(now); }
    }
  }

  async function toggleFavorite(ex: Exercise) {
    const isFav = favorites.value.includes(ex.id);
    favorites.value = isFav ? favorites.value.filter((id) => id !== ex.id) : [...favorites.value, ex.id];
    writeJson(keys.value!.favorites, favorites.value);
    setPendingFavorites({ ...pendingFavorites(), [ex.id]: isFav ? 'remove' : 'add' });
    await pushPendingFavorites();
  }

  function toggleMuscleFilter(group: string) {
    muscleFilters.value = muscleFilters.value.includes(group)
      ? muscleFilters.value.filter((g) => g !== group)
      : [...muscleFilters.value, group];
  }

  function selectSort(mode: SortMode) { sortMode.value = mode; sortOpen.value = false; }

  /** Letzter Satz je Übung, einmal pro Änderung der Historie berechnet (Katalog mit 250+ Karten). */
  const lastSets = computed(() => lastSetsByKey(allWorkouts.value));
  function lastSetLabel(ex: Exercise): string {
    const last = lastSets.value.get(`id:${ex.id}`);
    return last ? `${describeSet(last, ex.trackingType)} · ${formatRelative(last.date, clockDate.value)}` : '';
  }

  // =====================================================================
  // Satz erfassen
  // =====================================================================
  function planTargetFor(exerciseId: number | undefined | null): PlanTarget | null {
    return session.value.plan?.targets?.find((t) => t.exerciseId === exerciseId) ?? null;
  }

  function openSetModal(ex: Exercise, editIndex: number | null = null) {
    const sessionSets = session.value.sets.filter((s) => s.exerciseId === ex.id);
    const suggestion = planTargetFor(ex.id)?.suggestion;
    const fromPlan: WorkoutSet | null = suggestion && (suggestion.weight != null || suggestion.reps != null || suggestion.distance != null || suggestion.time != null)
      ? { weight: suggestion.weight ?? undefined, reps: suggestion.reps ?? undefined, distance: suggestion.distance ?? undefined, time: suggestion.time ?? undefined }
      : null;
    const source: WorkoutSet | null = editIndex !== null
      ? session.value.sets[editIndex]
      : sessionSets[sessionSets.length - 1] ?? fromPlan ?? lastSetFor(allWorkouts.value, `id:${ex.id}`);

    const type = ex.trackingType ?? TrackingType.WeightReps;
    setModal.value = {
      open: true,
      exercise: ex,
      editIndex,
      weight: source?.weight ?? (type === TrackingType.WeightReps && !(!ex.isCustom && BODYWEIGHT_EXERCISES.has(ex.id)) ? DEFAULTS.weight : 0),
      reps: source?.reps ?? (type === TrackingType.WeightReps ? DEFAULTS.reps : 0),
      distance: source?.distance ?? (type === TrackingType.DistanceTime ? DEFAULTS.distance : 0),
      time: source?.time ?? (type === TrackingType.Duration ? DEFAULTS.duration : type === TrackingType.DistanceTime ? DEFAULTS.time : 0),
      rpe: editIndex !== null ? source?.rpe ?? null : null,
      isWarmup: editIndex !== null ? !!source?.isWarmup : false,
      note: editIndex !== null ? source?.note ?? '' : '',
      showNote: editIndex !== null && !!source?.note,
      level: source?.level ?? null,
      power: source?.power ?? null,
      heartRate: source?.heartRate ?? null,
      cadence: source?.cadence ?? null,
      calories: editIndex !== null ? source?.calories ?? null : null,
    };
    if (type === TrackingType.Cardio && !source) setModal.value.time = DEFAULTS.cardio;
  }

  function closeSetModal() { setModal.value.open = false; }

  type StepField = 'weight' | 'reps' | 'distance' | 'time';
  function step(field: StepField, delta: number, min = 0, decimals = 2) {
    const value = Number(setModal.value[field]) || 0;
    const factor = 10 ** decimals;
    setModal.value[field] = Math.max(min, Math.round((value + delta) * factor) / factor);
  }

  function setWeightByPercentage(percent: number) {
    const pr = modalRecord.value?.maxWeight?.value ?? 0;
    if (pr > 0) setModal.value.weight = roundTo(pr * (percent / 100), 2.5);
  }

  function copyPrevious() {
    const p = modalPrevious.value;
    if (!p) return;
    Object.assign(setModal.value, { weight: p.weight ?? 0, reps: p.reps ?? 0, distance: p.distance ?? 0, time: p.time ?? 0 });
  }

  function buildSet(): { set: SessionSet; error?: undefined } | { set?: undefined; error: string } {
    const m = setModal.value;
    const ex = m.exercise!;
    const type = ex.trackingType ?? TrackingType.WeightReps;
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const set: SessionSet = {
      exerciseId: ex.id,
      exerciseName: ex.name,
      trackingType: type,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      weight: null, reps: null, distance: null, time: null,
      rpe: m.rpe ?? null,
      isWarmup: !!m.isWarmup,
      note: m.note.trim().slice(0, 200) || null,
      isAssisted: !!ex.isAssisted,
      perSide: !!ex.perSide,
    };
    if (type === TrackingType.Cardio) {
      // Ausdauergerät: Dauer Pflicht, der Rest so, wie das Display ihn zeigt (leer = nicht erfasst)
      const opt = (v: unknown, max: number, int = true) => {
        if (v === null || v === undefined || v === '') return null;
        const x = Number(v);
        return Number.isFinite(x) && x > 0 ? Math.min(max, int ? Math.round(x) : Math.round(x * 10) / 10) : null;
      };
      set.time = Math.max(0, Math.round(num(m.time)));
      set.distance = num(m.distance) > 0 ? Math.round(num(m.distance)) : null;
      set.level = opt(m.level, 100, false);
      set.power = opt(m.power, 3000);
      set.heartRate = opt(m.heartRate, 250);
      if (set.heartRate != null && set.heartRate < 30) set.heartRate = null;
      set.cadence = opt(m.cadence, 300);
      set.calories = opt(m.calories, 10000);
      if (!(set.time > 0)) return { error: t('cardio.error') };
      return { set };
    }
    if (type === TrackingType.WeightReps) {
      set.weight = Math.max(0, num(m.weight));
      set.reps = Math.max(0, Math.round(num(m.reps)));
      if (set.reps < 1) return { error: t('set.errors.reps') };
      if (set.weight > 1000) return { error: t('set.errors.weight') };
    } else if (type === TrackingType.DistanceTime) {
      set.distance = Math.max(0, num(m.distance));
      set.time = Math.max(0, num(m.time));
      if (!(set.distance > 0) && !(set.time > 0)) return { error: t('set.errors.distanceTime') };
    } else {
      set.time = Math.max(0, num(m.time));
      if (!(set.time > 0)) return { error: t('set.errors.duration') };
      set.weight = holdWeight(m) || null;
      if ((set.weight ?? 0) > 1000) return { error: t('set.errors.weight') };
    }
    return { set };
  }

  function saveSet() {
    unlockAudio();
    const result = buildSet();
    if (result.error !== undefined) { toast(result.error, 'error'); return; }
    const { set } = result;

    const wasPR = modalIsNewPR.value;
    const s = session.value;
    if (setModal.value.editIndex !== null) {
      s.sets.splice(setModal.value.editIndex, 1, set);
    } else {
      if (!s.startedAt || !s.sets.length) s.startedAt = new Date().toISOString();
      s.sets.push(set);
      const planRest = planTargetFor(set.exerciseId)?.restSeconds;
      if (settings.value.autoTimer && !isEditing.value) startTimer(planRest || (set.category === 'Football' ? settings.value.restField : settings.value.restGym));
      if (settings.value.vibration) (wasPR ? recordHaptic : tap)();
    }
    persistSession();
    closeSetModal();
    if (wasPR) toast(prLine(set), 'gold');
    void goalsStore.checkAchieved(set);
  }

  function editSessionSet(index: number) {
    const set = session.value.sets[index];
    const ex: Exercise = exercisesById.value.get(set.exerciseId) ?? {
      id: set.exerciseId, name: set.exerciseName, category: set.category ?? 'Gym',
      muscleGroup: set.muscleGroup ?? null, trackingType: trackingOf(set),
    };
    showReview.value = false;
    openSetModal(ex, index);
  }

  function removeSessionSet(index: number) {
    const s = session.value;
    s.sets.splice(index, 1);
    if (!s.sets.length && !s.order?.length && !s.plan && !isEditing.value) { s.startedAt = null; showReview.value = false; }
    persistSession();
  }

  // =====================================================================
  // Laufende Einheit als Blöcke (ein Tipp pro Satz)
  // =====================================================================
  /** Übung aus dem Katalog - oder aus Satz-/Plan-Daten rekonstruiert (gelöschte eigene Übung, Katalog noch nicht geladen). */
  function exerciseFor(id: number): Exercise {
    const known = exercisesById.value.get(id);
    if (known) return known;
    const set = session.value.sets.find((x) => x.exerciseId === id);
    const target = session.value.plan?.targets.find((x) => x.exerciseId === id);
    return {
      id,
      name: set?.exerciseName ?? target?.exerciseName ?? '?',
      category: set?.category ?? target?.category ?? 'Gym',
      muscleGroup: set?.muscleGroup ?? target?.muscleGroup ?? null,
      trackingType: set?.trackingType ?? (target?.trackingType as TrackingTypeValue | undefined) ?? TrackingType.WeightReps,
    };
  }

  const editingExclude = computed(() => {
    const e = session.value.editing;
    return e ? (e.kind === 'server' ? { id: e.id, clientId: e.clientId } : { clientId: e.clientId }) : null;
  });

  /** Eingaben im Geister-Satz pro Übung, bevor ✓ gedrückt wird. */
  const ghostDraft = ref<Record<number, Partial<Pick<GhostValues, 'weight' | 'reps' | 'distance' | 'time' | 'isWarmup'>>>>({});

  /** Ids der Blöcke - ändern sich nicht beim Tippen in den Geister-Satz. */
  const blockIds = computed(() => {
    const s = session.value;
    return blockOrder(s.order, (s.plan?.targets ?? []).map((x) => x.exerciseId), s.sets.map((x) => x.exerciseId));
  });
  /** Sätze der letzten Einheit je Übung (nur neu, wenn Historie oder Blöcke sich ändern). */
  const previousById = computed(() => {
    const gym = gymKey(sessionGym.value, mainGym.value);
    // Maschinen: "letztes Mal" aus demselben Studio (sonst stünde das Gewicht vom anderen Stapel im Feld)
    return new Map(blockIds.value.map((id) => {
      const prefer = isGymDependent(exercisesById.value.get(id)) ? (w: Workout) => gymKey(w.gym, mainGym.value) === gym : null;
      return [id, previousSets(allWorkouts.value, id, editingExclude.value, prefer)];
    }));
  });

  const workoutBlocks = computed<WorkoutBlock[]>(() => {
    const s = session.value;
    return blockIds.value.map((id) => {
      const exercise = exerciseFor(id);
      const sets = s.sets.map((x, index) => ({ ...x, index })).filter((x) => x.exerciseId === id);
      const target = planTargetFor(id);
      const previous = previousById.value.get(id) ?? [];
      const goal = goalsStore.viewFor(id);
      const ghost = ghostFor({
        trackingType: exercise.trackingType ?? TrackingType.WeightReps,
        bodyweight: !exercise.isCustom && BODYWEIGHT_EXERCISES.has(id),
        index: sets.length,
        sessionSets: sets,
        template: s.templates?.[id] ?? null,
        // Plan geht vor; sonst führt das Kraft-Ziel (Gewicht der nächsten Stufe)
        plan: target?.suggestion ?? (isEditing.value ? null : goalsStore.suggestionFor(id)),
        previous,
      });
      return {
        exercise, sets, workingDone: sets.filter((x) => !x.isWarmup).length, target, previous,
        ghost: { ...ghost, ...ghostDraft.value[id] },
        done: !!s.done?.includes(id) || !!s.notes?.[id]?.skipped,
        goal,
        note: s.notes?.[id] ?? null,
        hint: s.hints?.[id] ?? null,
      };
    });
  });

  function ensureStarted() {
    if (session.value.startedAt) return;
    session.value.startedAt = new Date().toISOString();
    if (!session.value.plan && !isEditing.value) announceSessionStart();
  }

  /** Übungen als Blöcke hinzufügen (ohne Satz). Startet die Einheit. */
  function addExercises(ids: readonly number[]) {
    const s = session.value;
    const order = blockOrder(s.order, (s.plan?.targets ?? []).map((x) => x.exerciseId), s.sets.map((x) => x.exerciseId));
    for (const id of ids) if (!order.includes(id)) order.push(id);
    s.order = order;
    ensureStarted();
    persistSession();
  }

  async function removeBlock(id: number) {
    const s = session.value;
    if (s.sets.some((x) => x.exerciseId === id)) {
      const ok = await confirm({ title: t('workout.confirm.removeTitle'), message: t('workout.confirm.removeMessage', { name: trExerciseName(exerciseFor(id)) }), confirmText: t('common.remove'), danger: true });
      if (!ok) return;
    }
    s.sets = s.sets.filter((x) => x.exerciseId !== id);
    s.order = (s.order ?? []).filter((x) => x !== id);
    if (s.plan) s.plan = { ...s.plan, targets: s.plan.targets.filter((x) => x.exerciseId !== id) };
    if (s.templates) delete s.templates[id];
    if (s.done) s.done = s.done.filter((x) => x !== id);
    if (s.notes) delete s.notes[id];
    if (s.hints) delete s.hints[id];
    delete ghostDraft.value[id];
    if (!s.sets.length && !s.order.length && !s.plan && !isEditing.value) s.startedAt = null;
    persistSession();
  }

  function moveBlock(id: number, delta: -1 | 1) {
    const order = workoutBlocks.value.map((b) => b.exercise.id);
    const i = order.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    session.value.order = order;
    persistSession();
  }

  /** Übung an eine neue Position ziehen (Drag & Drop). */
  function reorderBlock(id: number, toIndex: number) {
    const order = workoutBlocks.value.map((b) => b.exercise.id);
    const from = order.indexOf(id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(order.length - 1, toIndex));
    if (from === to) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    session.value.order = order;
    persistSession();
  }

  function setGhostValue(id: number, field: 'weight' | 'reps' | 'distance' | 'time', value: unknown) {
    const num = Number(String(value).replace(',', '.'));
    ghostDraft.value = { ...ghostDraft.value, [id]: { ...ghostDraft.value[id], [field]: Number.isFinite(num) ? Math.max(0, num) : 0 } };
  }

  function stepGhost(id: number, field: 'weight' | 'reps' | 'distance' | 'time', delta: number) {
    const block = workoutBlocks.value.find((b) => b.exercise.id === id);
    if (!block) return;
    const value = Math.max(0, Math.round((Number(block.ghost[field]) + delta) * 100) / 100);
    setGhostValue(id, field, value);
  }

  function toggleGhostWarmup(id: number) {
    const block = workoutBlocks.value.find((b) => b.exercise.id === id);
    if (!block) return;
    ghostDraft.value = { ...ghostDraft.value, [id]: { ...ghostDraft.value[id], isWarmup: !block.ghost.isWarmup } };
  }

  /** Prüft Werte eines Satzes; gibt eine Fehlermeldung zurück oder null. */
  function validateSet(set: SessionSet): string | null {
    if (set.trackingType === TrackingType.WeightReps) {
      if ((set.reps ?? 0) < 1) return t('set.errors.reps');
      if ((set.weight ?? 0) > 1000) return t('set.errors.weight');
    } else if (set.trackingType === TrackingType.DistanceTime) {
      if (!((set.distance ?? 0) > 0) && !((set.time ?? 0) > 0)) return t('set.errors.distanceTime');
    } else if (set.trackingType === TrackingType.Cardio) {
      if (!((set.time ?? 0) > 0)) return t('cardio.error');
    } else {
      if (!((set.time ?? 0) > 0)) return t('set.errors.duration');
      if ((set.weight ?? 0) > 1000) return t('set.errors.weight');
    }
    return null;
  }

  function isNewRecord(set: SessionSet): boolean {
    // An Maschinen nur im selben Studio vergleichen - der Stapel im anderen Studio wiegt anders
    const r = gymRecords.value.get(recordKeyFor(set.exerciseId, sessionGym.value));
    if (!r || set.isWarmup) return false;
    if (set.isAssisted) return !!r.minAssist && betterAssist(r.minAssist, set.weight ?? 0, set.reps ?? 0);
    if (set.trackingType === TrackingType.Cardio) return (r.longest?.value ?? 0) > 0 && (set.time ?? 0) > r.longest!.value + 59;
    if (set.trackingType === TrackingType.WeightReps) return (r.maxWeight?.value ?? 0) > 0 && (set.weight ?? 0) > r.maxWeight!.value;
    if (set.trackingType === TrackingType.DistanceTime) {
      const speed = setSpeed({ distance: set.distance ?? 0, time: set.time ?? 0 });
      return (r.topSpeed?.value ?? 0) > 0 && speed > r.topSpeed!.value;
    }
    return bestHold(r, set.weight) > 0 && (set.time ?? 0) > bestHold(r, set.weight);
  }

  /** ✓ im Geister-Satz: Satz mit den angezeigten Werten loggen. */
  /** Zuletzt per ✓ geloggter Satz - für die kurze Bestätigungs-Animation der Zeile (Rekord = Gold). */
  const lastLogged = ref<{ index: number; pr: boolean; at: number } | null>(null);

  function quickLog(id: number) {
    unlockAudio();
    const block = workoutBlocks.value.find((b) => b.exercise.id === id);
    if (!block) return;
    const ex = block.exercise;
    const type = ex.trackingType ?? TrackingType.WeightReps;
    const g = block.ghost;
    const set: SessionSet = {
      exerciseId: ex.id,
      exerciseName: ex.name,
      trackingType: type,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      weight: type === TrackingType.WeightReps ? g.weight : type === TrackingType.Duration ? holdWeight(g) || null : null,
      reps: type === TrackingType.WeightReps ? Math.round(g.reps) : null,
      distance: type === TrackingType.DistanceTime || (type === TrackingType.Cardio && g.distance > 0) ? g.distance : null,
      time: type === TrackingType.WeightReps ? null : type === TrackingType.Cardio ? Math.round(g.time) : g.time,
      rpe: null,
      isWarmup: !!g.isWarmup,
      note: null,
      isAssisted: !!ex.isAssisted,
      perSide: !!ex.perSide,
    };
    const error = validateSet(set);
    if (error) { toast(error, 'error'); return; }
    const wasPR = isNewRecord(set);
    ensureStarted();
    session.value.sets.push(set);
    lastLogged.value = { index: session.value.sets.length - 1, pr: wasPR, at: Date.now() };
    const { [id]: _done, ...rest } = ghostDraft.value;
    ghostDraft.value = rest;
    const planRest = block.target?.restSeconds;
    if (settings.value.autoTimer && !isEditing.value && !set.isWarmup) startTimer(planRest || (set.category === 'Football' ? settings.value.restField : settings.value.restGym));
    if (settings.value.vibration) (wasPR ? recordHaptic : tap)();
    // Plan-Ziel erfüllt -> Übung automatisch abschließen (kein "hängender" nächster Satz)
    if (block.target?.sets && !set.isWarmup && block.workingDone + 1 >= block.target.sets) markDone(id, true);
    rpePrompt.value = settings.value.rpePrompt && !set.isWarmup && type === TrackingType.WeightReps ? { index: session.value.sets.length - 1, exerciseId: id } : null;
    persistSession();
    if (wasPR) toast(prLine(set), 'gold');
    void goalsStore.checkAchieved(set);
  }

  // ---------- Timer für Zeit-Übungen (Planke, Isometrie) ----------
  /**
   * Halte-Timer. Einseitige Übungen (Seitstütz): erst Seite 1, dann Seitenwechsel mit längerem Vorlauf, dann Seite 2.
   * Geloggt wird die Zeit pro Seite (die kürzere der beiden - so steht da, was beide Seiten geschafft haben).
   */
  const holdTimer = ref<{ exerciseId: number; target: number; startedAt: number; pausedAt: number | null; pausedMs: number; sides: 1 | 2; side: 1 | 2; lead: number; firstSide: number | null } | null>(null);
  function startHold(id: number) {
    const block = workoutBlocks.value.find((b) => b.exercise.id === id);
    const target = Math.max(1, Math.round(block?.ghost.time ?? 30));
    holdTimer.value = { exerciseId: id, target, startedAt: Date.now(), pausedAt: null, pausedMs: 0, sides: block?.exercise.perSide ? 2 : 1, side: 1, lead: 3, firstSide: null };
  }
  /** Seite 1 fertig: Seitenwechsel (5 s Vorlauf), Seite 2 bekommt dieselbe Zeit als Ziel. */
  function switchHoldSide(seconds: number) {
    const h = holdTimer.value;
    if (!h) return;
    holdTimer.value = { ...h, side: 2, firstSide: seconds, target: Math.max(1, Math.round(seconds)), startedAt: Date.now(), pausedAt: null, pausedMs: 0, lead: 5 };
  }
  function closeHoldTimer() { holdTimer.value = null; }
  /** Abgebrochen (vielleicht aus Versehen): "Zurückholen" öffnet ihn pausiert an derselben Stelle. */
  function cancelHold() {
    const h = holdTimer.value;
    if (!h) return;
    const pausedAt = h.pausedAt ?? Date.now();
    holdTimer.value = null;
    // Mit Namen: sonst stehen bei geschlossener Pause + Planke zwei gleiche Meldungen übereinander
    toast(t('timer.closedFor', { name: trExerciseName(exerciseFor(h.exerciseId)) }), 'info', { label: t('timer.restore'), run: () => { if (!holdTimer.value && user.value) holdTimer.value = { ...h, pausedAt }; } });
  }
  /** Zielzeit ändern (auch pausiert). */
  function adjustHold(delta: number) {
    const h = holdTimer.value;
    if (h) holdTimer.value = { ...h, target: h.target + delta };
  }
  /** Gehaltene Sekunden als Satz loggen (wie ✓, nur mit der gemessenen Zeit). */
  function logHold(id: number, seconds: number) {
    holdTimer.value = null;
    setGhostValue(id, 'time', seconds);
    quickLog(id);
  }

  // ---------- Übungs-Info (Technik, eigene Werte, Ziel) ----------
  /** Geöffnete Info-Seite einer Übung; `source` = von wo (im Picker gibt es "Auswählen"). */
  /** source "overlay": geöffnet aus einem Sheet darüber (Routine, Coach-Karte) - liegt dann ganz oben. */
  const exerciseInfo = ref<{ id: number; source: 'picker' | 'workout' | 'catalog' | 'overlay' | 'guide' } | null>(null);
  function openExerciseInfo(id: number, source: 'picker' | 'workout' | 'catalog' | 'overlay' | 'guide' = 'workout') { exerciseInfo.value = { id, source }; }
  function closeExerciseInfo() { exerciseInfo.value = null; }

  // ---------- Übung abschließen / Satz löschen / RPE nachtragen ----------
  /** Satz, dessen RPE direkt unter der Zeile abgefragt wird (verschwindet nach Auswahl oder beim nächsten Satz). */
  const rpePrompt = ref<{ index: number; exerciseId: number } | null>(null);

  function markDone(id: number, done: boolean) {
    const s = session.value;
    const list = (s.done ?? []).filter((x) => x !== id);
    s.done = done ? [...list, id] : list;
    persistSession();
  }
  /** Von Hand abgeschlossen: offene RPE-Frage dieser Übung schließen (automatisch abgeschlossen bleibt sie stehen). */
  function completeBlock(id: number) {
    if (rpePrompt.value?.exerciseId === id) rpePrompt.value = null;
    markDone(id, true);
  }
  function reopenBlock(id: number) {
    // "Doch machen": eine Auslassung gilt dann nicht mehr (die Notiz bleibt)
    const n = session.value.notes?.[id];
    if (n?.skipped) setExerciseNote(id, { ...n, skipped: false, reason: n.reason === 'equipment' || n.reason === 'time' || n.reason === 'fatigue' ? null : n.reason ?? null });
    markDone(id, false);
  }

  // ---------- Notiz / Auslassen pro Übung ----------
  const noteSheetFor = ref<number | null>(null);
  function openNoteSheet(id: number) { noteSheetFor.value = id; }
  function closeNoteSheet() { noteSheetFor.value = null; }
  /** Notiz setzen; leer und nicht ausgelassen = Notiz entfernen. Auslassen schließt die Übung (kein offener Satz). */
  function setExerciseNote(id: number, value: { note?: string | null; skipped?: boolean; reason?: ExerciseNote['reason']; pain?: number | null }) {
    const s = session.value;
    const note = value.note?.trim().slice(0, 200) || null;
    const skipped = !!value.skipped;
    const reason = value.reason ?? null;
    const pain = typeof value.pain === 'number' && value.pain >= 0 && value.pain <= 10 ? Math.round(value.pain) : null;
    const notes = { ...(s.notes ?? {}) };
    if (!note && !skipped && !reason && pain == null) delete notes[id];
    else notes[id] = { exerciseId: id, note, skipped, reason, pain };
    s.notes = notes;
    if (skipped) {
      s.done = [...new Set([...(s.done ?? []), id])];
      if (rpePrompt.value?.exerciseId === id) rpePrompt.value = null;
    }
    // Übung ohne Satz, aber mit Notiz: als Block behalten (sonst verschwindet sie aus der Einheit)
    if (notes[id] && !(s.order ?? []).includes(id)) s.order = [...workoutBlocks.value.map((b) => b.exercise.id).filter((x) => x !== id), id];
    ensureStarted();
    persistSession();
  }

  // ---------- KI im Training ----------
  /** Die laufende Einheit für den Coach (null = kein Training). */
  function liveSessionForAi(): string | null {
    if (!sessionActive.value) return null;
    const s = session.value;
    const planDayName = s.plan ? (programs.value.find((p) => p.id === s.plan!.programId) && s.plan.dayName) || s.plan.dayName : null;
    return liveSessionText({
      startedAt: s.startedAt,
      gym: sessionGym.value,
      planDayName,
      order: workoutBlocks.value.map((b) => b.exercise.id),
      sets: s.sets,
      done: workoutBlocks.value.filter((b) => b.done).map((b) => b.exercise.id),
      notes: s.notes ?? {},
      targets: new Map((s.plan?.targets ?? []).map((x) => [x.exerciseId, { sets: x.sets, repsMin: x.repsMin, repsMax: x.repsMax, time: x.time, distance: x.distance, targetRpe: x.targetRpe, note: x.note }])),
    }, (id) => exercisesById.value.get(id), new Date());
  }

  /** Änderungen der KI übernehmen - mit Rückgängig. Geloggte Sätze bleiben immer erhalten. */
  function applyWorkoutChange(ops: readonly WorkoutOp[]): boolean {
    if (!sessionActive.value) { toast(t('ai.actions.noSession'), 'error'); return false; }
    const before = JSON.parse(JSON.stringify(session.value)) as Session;
    const { session: next, touched } = applyWorkoutOps(session.value, ops);
    session.value = next;
    const drafts = { ...ghostDraft.value };
    for (const id of touched) delete drafts[id];
    ghostDraft.value = drafts;
    rpePrompt.value = null;
    ensureStarted();
    persistSession();
    toast(t('ai.actions.workoutApplied'), 'success', {
      label: t('common.undo'),
      run: () => { session.value = before; ghostDraft.value = {}; persistSession(); },
    });
    return true;
  }

  function setSetRpe(index: number, rpe: number | null) {
    const set = session.value.sets[index];
    if (!set) return;
    session.value.sets.splice(index, 1, { ...set, rpe });
    if (rpePrompt.value?.index === index) rpePrompt.value = null;
    if (settings.value.vibration) tap();
    persistSession();
  }
  function dismissRpePrompt() { rpePrompt.value = null; }

  /** Satz löschen - mit "Rückgängig" im Toast (Wischen ist schnell, ein Versehen soll nichts kosten). */
  function deleteSessionSet(index: number) {
    const s = session.value;
    const set = s.sets[index];
    if (!set) return;
    const wasDone = !!s.done?.includes(set.exerciseId);
    s.sets.splice(index, 1);
    rpePrompt.value = null;
    // Gelöschter Satz unter dem Plan-Ziel -> Übung wieder öffnen
    const target = planTargetFor(set.exerciseId);
    if (wasDone && target?.sets && s.sets.filter((x) => x.exerciseId === set.exerciseId && !x.isWarmup).length < target.sets) markDone(set.exerciseId, false);
    persistSession();
    toast(t('workout.toast.setDeleted'), 'info', {
      label: t('common.undo'),
      run: () => {
        const at = Math.min(index, session.value.sets.length);
        session.value.sets.splice(at, 0, set);
        if (wasDone) markDone(set.exerciseId, true);
        ensureStarted();
        persistSession();
      },
    });
  }

  // ---------- Übungsauswahl ----------
  const picker = ref({
    open: false, query: '', filter: 'recent' as PickerFilter, category: 'Gym' as 'Gym' | 'Football', muscle: null as string | null, selected: [] as number[],
    /** Ersetzen-Modus: diese Übung wird gegen die gewählte getauscht (ein Tipp genügt). */
    replaceFor: null as number | null,
  });

  /** "Was trainieren wir?" unter "Alle": gewählte Zonen und die aufgeklappte Familie. */
  const pickerZones = ref<Zone[]>([]);
  const pickerFamily = ref<string | null>(null);
  function resetPickerZones(zones: Zone[]) { pickerZones.value = zones; pickerFamily.value = null; }
  // Jedes Öffnen setzt ein neues Objekt: beim Ersetzen mit den Zonen der alten Übung starten, auf dem Platz mit "Platz"
  watch(picker, (p) => {
    const old = p.replaceFor != null ? exerciseFor(p.replaceFor) : null;
    resetPickerZones(old ? zonesOf(old) : p.category === 'Football' ? ['field'] : []);
  }, { flush: 'sync' });

  function openPicker() {
    void loadAllLocales(); // mehrsprachige Suche
    picker.value = { open: true, query: '', filter: records.value.size ? 'recent' : 'all', category: area.value, muscle: null, selected: [], replaceFor: null };
  }
  /** "Ersetzen" im Block-Menü: z. B. kein Ball da -> passende Alternative wählen. */
  function openReplace(id: number) {
    void loadAllLocales();
    const ex = exerciseFor(id);
    picker.value = { open: true, query: '', filter: 'all', category: ex?.category === 'Football' ? 'Football' : 'Gym', muscle: null, selected: [], replaceFor: id };
  }
  /** Vorschläge im Ersetzen-Modus. */
  const replaceSuggestions = computed<Alternative[]>(() => {
    const id = picker.value.replaceFor;
    const original = id != null ? exerciseFor(id) : null;
    if (!original) return [];
    const exclude = new Set(workoutBlocks.value.map((b) => b.exercise.id));
    return alternativesFor(original, exercises.value, { exclude, used: (x) => usage.value.get(`id:${x}`) ?? 0 });
  });
  /** Übung im Block tauschen. Schon geloggte Sätze bleiben beim Original (das dann als fertig gilt). */
  function replaceBlock(fromId: number, toId: number) {
    const s = session.value;
    const order = workoutBlocks.value.map((b) => b.exercise.id);
    const at = order.indexOf(fromId);
    if (at < 0 || order.includes(toId)) return;
    const hasSets = s.sets.some((x) => x.exerciseId === fromId);
    const to = exerciseFor(toId);
    // Plan-Vorgabe übernehmen, damit Fortschritt und Hinweise weiterlaufen
    if (s.plan?.targets) {
      const target = s.plan.targets.find((x) => x.exerciseId === fromId);
      if (target && !s.plan.targets.some((x) => x.exerciseId === toId)) {
        const copy: PlanTarget = { ...target, exerciseId: toId, exerciseName: to?.name ?? target.exerciseName, replacedFrom: target.exerciseName, suggestion: { kind: 'new' } as TargetSuggestion };
        // Teilweise erledigt: das Original zählt nur, was geschafft ist - der Ersatz bekommt den Rest
        const done = s.sets.filter((x) => x.exerciseId === fromId && !x.isWarmup).length;
        s.plan.targets = hasSets
          ? [...s.plan.targets.map((x) => (x.exerciseId === fromId ? { ...x, sets: Math.min(x.sets, Math.max(1, done)) } : x)), { ...copy, sets: Math.max(1, target.sets - done) }]
          : s.plan.targets.map((x) => (x.exerciseId === fromId ? copy : x));
      }
    }
    if (hasSets) {
      order.splice(at + 1, 0, toId);
      s.done = [...new Set([...(s.done ?? []), fromId])];
    } else {
      order.splice(at, 1, toId);
      if (s.templates) delete s.templates[fromId];
      s.done = (s.done ?? []).filter((x) => x !== fromId);
      delete ghostDraft.value[fromId];
    }
    s.order = order;
    ensureStarted();
    persistSession();
    toast(t('workout.toast.replaced', { from: trExerciseName(fromId), to: trExerciseName(toId) }), 'success');
  }
  function togglePicked(id: number) {
    if (picker.value.replaceFor != null) {
      const from = picker.value.replaceFor;
      picker.value.open = false;
      picker.value.replaceFor = null;
      replaceBlock(from, id);
      return;
    }
    const sel = picker.value.selected;
    picker.value.selected = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
  }
  function confirmPicker() {
    const ids = picker.value.selected;
    picker.value.open = false;
    if (ids.length) addExercises(ids);
  }

  const pickerMuscles = computed(() => [...new Set(exercises.value.filter((e) => e.category === picker.value.category).map((e) => e.muscleGroup || 'Other'))].sort());

  const pickerResults = computed(() => {
    const p = picker.value;
    const inWorkout = new Set(workoutBlocks.value.map((b) => b.exercise.id));
    // Mit Suchbegriff: alle Kategorien durchsuchen (man weiß nicht immer, wo eine Übung einsortiert ist).
    const pool = homeOnly.value ? exercises.value.filter(isHomeFriendly) : exercises.value;
    if (normalize(p.query)) return searchExercises(p.query, pool).slice(0, 60).map((e) => ({ e, inWorkout: inWorkout.has(e.id) }));
    let list = pool.filter((e) => e.category === p.category);
    if (p.muscle) list = list.filter((e) => (e.muscleGroup || 'Other') === p.muscle);
    const last = (e: Exercise) => String(records.value.get(`id:${e.id}`)?.lastDate ?? '');
    if (p.filter === 'recent') list = list.filter((e) => last(e)).sort((a, b) => last(b).localeCompare(last(a)));
    else if (p.filter === 'favorites') list = list.filter((e) => favorites.value.includes(e.id));
    if (p.filter !== 'recent') list = [...list].sort((a, b) => trExerciseName(a).localeCompare(trExerciseName(b), intlLocale()));
    return list.map((e) => ({ e, inWorkout: inWorkout.has(e.id) }));
  });

  function togglePickerZone(zone: Zone) {
    const zones = pickerZones.value;
    resetPickerZones(zones.includes(zone) ? zones.filter((z) => z !== zone) : [...zones, zone]);
  }
  /** Tab "Alle" ohne Suche: Zone -> Familie -> Variante. */
  const pickerGroups = computed(() => {
    const inWorkout = new Set(workoutBlocks.value.map((b) => b.exercise.id));
    const picked = new Set(picker.value.selected);
    const pool = homeOnly.value ? exercises.value.filter(isHomeFriendly) : exercises.value;
    return groupByZone(pool, pickerZones.value, (a, b) => trExerciseName(a).localeCompare(trExerciseName(b), intlLocale())).map(({ zone, families }) => ({
      zone,
      families: families.map(({ key, items }: { key: FamilyKey; items: Exercise[] }) => ({
        key, id: `${zone ?? 'own'}:${key}`,
        items: items.map((e) => ({ e, inWorkout: inWorkout.has(e.id) })),
        picked: items.filter((e) => picked.has(e.id)).length,
      })),
    }));
  });

  /** "Passt gut zu ...": was schon in der Einheit oder in der Auswahl steckt, wird nicht noch einmal vorgeschlagen. */
  function pairingsOf(exercise: Exercise): Pairing[] {
    const exclude = new Set([...workoutBlocks.value.map((b) => b.exercise.id), ...(picker.value.open ? picker.value.selected : [])]);
    return pairingsFor(exercise, exercises.value, { exclude, used: (x) => usage.value.get(`id:${x}`) ?? 0 });
  }

  /** "+" im Katalog: Übung als Block in die Einheit (startet sie bei Bedarf). */
  function addFromCatalog(ex: Exercise) {
    addExercises([ex.id]);
    toast(t('workout.toast.added', { name: trExerciseName(ex) }), 'success');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Leere Einheit starten: Übungsauswahl öffnen. */
  async function startWorkout() {
    openPicker();
  }

  /** Erste Einheit des Tages: kurze Motivations-Zeile. */
  function announceSessionStart() {
    if (!settings.value.motivation) return;
    const today = dayKey(new Date());
    if (allWorkouts.value.some((w) => dayKey(new Date(String(w.date))) === today)) return;
    const line = eventLine('sessionStart', {});
    if (line) toast(line, 'info');
  }

  /** Ergänzt Kategorie/Typ für Sätze aus Altdaten, sobald der Übungskatalog geladen ist. */
  function enrichSession() {
    if (!session.value.sets.length) return;
    session.value.sets = session.value.sets.map((s) => {
      const ex = exercisesById.value.get(s.exerciseId);
      return ex ? { ...s, category: s.category ?? ex.category, trackingType: s.trackingType ?? ex.trackingType, muscleGroup: s.muscleGroup ?? ex.muscleGroup } : s;
    });
    persistSession();
  }

  /** confirmed: schon per Gedrückthalten bestätigt (HoldButton) - keine Rückfrage. */
  async function abortSession(opts?: { confirmed?: boolean }) {
    const ok = opts?.confirmed === true || await confirm(isEditing.value
      ? { title: t('session.confirm.discardChangesTitle'), message: t('session.confirm.discardChangesMessage'), confirmText: t('session.discard'), danger: true }
      : { title: t('session.confirm.discardSessionTitle'), message: t('session.confirm.discardSessionMessage'), confirmText: t('session.discard'), danger: true });
    if (!ok) return;
    session.value = EMPTY_SESSION();
    ghostDraft.value = {};
    persistSession();
    stopTimer();
    showReview.value = false;
  }

  /** Schritt 1: Abschluss-Dialog (Session-RPE, Notiz, Datum, Dauer). */
  function finishSession() {
    if (!session.value.sets.length) return;
    const meta = session.value.meta;
    const startedAt = session.value.startedAt ?? new Date().toISOString();
    const elapsedMin = Math.round((Date.now() - new Date(startedAt).getTime()) / 60000);
    finishModal.value = {
      open: true,
      sessionRpe: meta?.sessionRpe ?? null,
      quality: meta?.quality ?? null,
      notes: meta?.notes ?? '',
      date: toLocalInput(meta?.date ?? startedAt),
      durationMin: meta
        ? (meta.durationSeconds ? Math.round(meta.durationSeconds / 60) : null)
        : (elapsedMin > 0 && elapsedMin <= 1440 ? elapsedMin : null),
      error: '',
    };
    showReview.value = false;
  }

  /** Schritt 2: Einheit lokal sichern (Queue) und synchronisieren. */
  async function confirmFinish() {
    if (storing.value) return;
    const f = finishModal.value;
    const s = session.value;
    const date = f.date ? new Date(f.date) : new Date(s.startedAt ?? Date.now());
    if (Number.isNaN(date.getTime())) { f.error = t('finish.errors.date'); return; }
    if (date.getTime() > Date.now() + 60 * 60 * 1000) { f.error = t('finish.errors.future'); return; }
    const minutes = Number(f.durationMin);
    const base = {
      date: date.toISOString(),
      durationSeconds: minutes > 0 && minutes <= 1440 ? Math.round(minutes * 60) : null,
      sessionRpe: f.sessionRpe ?? null,
      quality: f.quality ?? null,
      notes: f.notes?.trim() ? f.notes.trim().slice(0, 500) : null,
      programDayId: s.plan?.dayId ?? s.meta?.programDayId ?? null,
      workoutType: inferWorkoutType(s.sets),
      sets: s.sets.map((x) => ({ ...x })),
      gym: sessionGym.value?.trim() || null,
      exerciseNotes: Object.values(s.notes ?? {}).filter((n) => n.skipped || n.note?.trim() || n.reason || n.pain != null).map((n) => ({ ...n })),
      status: QueueStatus.Pending,
      attempts: 0,
      error: null,
    };

    // 1. Immer zuerst lokal sichern (offline-first) ...
    const editing = s.editing;
    const before = queue.value;
    let saved: QueueEntry;
    if (editing?.kind === 'server') {
      saved = { ...base, op: 'update', workoutId: editing.id, clientId: editing.clientId ?? newClientId() };
      queue.value = [...queue.value.filter((q) => !(isUpdate(q) && q.workoutId === editing.id)), saved];
    } else if (editing?.kind === 'pending') {
      const existing = queue.value.find((q) => q.clientId === editing.clientId);
      saved = { ...base, op: existing?.op ?? 'create', workoutId: existing?.workoutId, clientId: editing.clientId };
      const entry = saved;
      queue.value = existing ? queue.value.map((q) => (q === existing ? entry : q)) : [...queue.value, entry];
    } else {
      saved = { ...base, clientId: s.finishId ?? newClientId() };
      queue.value = [...queue.value, saved];
    }
    if (!persistQueue()) {
      // Speicher voll: nur weiter, wenn der Server die Einheit hat. Inzwischen Geändertes bleibt offen (gleiche clientId).
      const content = () => JSON.stringify([s.sets, Object.values(s.notes ?? {})], (key, v) => (key === 'exerciseId' ? undefined : v));
      const sent = content();
      const ok = await sendUnstored(saved, before);
      if (session.value !== s) return; // inzwischen verworfen oder abgemeldet
      if (!ok || content() !== sent) {
        if (!editing) s.finishId = saved.clientId;
        persistSession();
        if (!ok) f.error = t('sync.storageFull');
        return;
      }
    }
    // Geplante Einzel-Einheit: als erledigt markieren und mit der Einheit verknüpfen
    if (s.plan?.plannedId && !editing) plannedStore.markDone(s.plan.plannedId, saved.clientId!);

    // Zusammenfassung (nur für neue Einheiten): Erholung aus den Sätzen, bevor die Session geleert wird
    if (!editing) {
      // Die neue Einheit liegt schon in der Warteschlange und zählt damit in allWorkouts mit
      const total = allWorkouts.value.length;
      const rpe = base.sessionRpe;
      const key = isMilestone(total) ? 'milestone' : (rpe ?? 0) >= 8.5 ? 'finishHard' : 'finish';
      summary.value = {
        first: total === 1 && historyKnown.value,
        line: settings.value.motivation ? eventLine(key, { total }) : t('finish.toast.saved'),
        recovery: estimateRecovery(base.sets.map((x) => ({ ...x, ...muscleOf(x.exerciseId) })), {
          kind: base.workoutType, sessionRpe: rpe, durationMin: base.durationSeconds ? base.durationSeconds / 60 : null,
          rehab: base.programDayId != null && rehabDayIds.value.has(base.programDayId),
        }),
        at: new Date(new Date(base.date).getTime() + (base.durationSeconds ?? 0) * 1000).toISOString(),
        sets: base.sets.filter((x) => !x.isWarmup).length,
        volume: summarizeWorkout({ sets: base.sets }).volume,
        minutes: base.durationSeconds ? Math.round(base.durationSeconds / 60) : null,
        rpe,
      };
    }

    session.value = EMPTY_SESSION();
    ghostDraft.value = {};
    persistSession();
    stopTimer();
    finishModal.value.open = false;
    tab.value = 'Data';
    dataPage.value = 'history';
    // 2. ... dann synchronisieren.
    // Neue Einheit: die Zusammenfassung bestätigt das Speichern schon - kein zweiter "Gespeichert"-Toast
    await syncAndAnnounce(saved.clientId, editing ? t('finish.toast.updated') : '', t(editing ? 'finish.toast.updatedOffline' : 'finish.toast.savedOffline'));
  }

  /** Sätze einer Einheit in das Format der laufenden Session übernehmen. */
  function toSessionSets(sets: readonly WorkoutSet[], { keepDetails }: { keepDetails: boolean }): SessionSet[] {
    return sets.map((s) => {
      const ex = s.exerciseId != null ? exercisesById.value.get(s.exerciseId) : undefined;
      return {
        exerciseId: s.exerciseId!,
        exerciseName: s.exerciseName ?? s.name ?? '?',
        trackingType: s.trackingType ?? ex?.trackingType ?? trackingOf(s),
        muscleGroup: s.muscleGroup ?? ex?.muscleGroup,
        category: s.category ?? ex?.category,
        weight: s.weight, reps: s.reps, distance: s.distance, time: s.time,
        level: s.level ?? null, power: s.power ?? null, heartRate: keepDetails ? s.heartRate ?? null : null, cadence: s.cadence ?? null,
        calories: keepDetails ? s.calories ?? null : null,
        isAssisted: s.isAssisted ?? ex?.isAssisted ?? false, perSide: s.perSide ?? ex?.perSide ?? false,
        rpe: keepDetails ? s.rpe ?? null : null,
        isWarmup: !!s.isWarmup,
        note: keepDetails ? s.note ?? null : null,
      };
    });
  }

  async function repeatWorkout(workout: Workout) {
    if (sessionActive.value) {
      const ok = await confirm({ title: t('session.confirm.replaceTitle'), message: t('session.confirm.replaceRepeat'), confirmText: t('session.confirm.replace') });
      if (!ok) return;
    }
    // Als Vorlage laden: gleiche Übungen in gleicher Reihenfolge, jeder Satz steht vorausgefüllt bereit (✓ = erledigt).
    const planned = toSessionSets(workout.sets, { keepDetails: false });
    const templatesById: Record<number, WorkoutSet[]> = {};
    for (const x of planned) (templatesById[x.exerciseId] ??= []).push({ weight: x.weight, reps: x.reps, distance: x.distance, time: x.time, isWarmup: x.isWarmup });
    session.value = { ...EMPTY_SESSION(), startedAt: new Date().toISOString(), order: [...new Set(planned.map((x) => x.exerciseId))], templates: templatesById };
    ghostDraft.value = {};
    stopTimer();
    persistSession();
    openTraining(planned.some((x) => x.category === 'Gym') ? 'Gym' : 'Football');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Bestehende Einheit bearbeiten: wird in die Session geladen, "Finish" speichert per PUT (auch offline über die Queue). */
  async function editWorkout(workout: Workout) {
    if (!workout.pending && !workout.id) return;
    if (workout.workoutType === MATCH) { openMatchModal(workout); return; }
    if (workout.workoutType === TEAM) { openTeamModal(workout); return; }
    if (sessionActive.value) {
      const ok = await confirm({ title: t('session.confirm.replaceTitle'), message: t('session.confirm.replaceEdit'), confirmText: t('common.edit') });
      if (!ok) return;
    }
    stopTimer();
    session.value = {
      startedAt: workout.date,
      sets: toSessionSets(workout.sets, { keepDetails: true }),
      editing: workout.pending ? { kind: 'pending', clientId: workout.clientId! } : { kind: 'server', id: workout.id!, clientId: workout.clientId },
      meta: { date: workout.date, durationSeconds: workout.durationSeconds, sessionRpe: workout.sessionRpe, quality: workout.quality ?? null, notes: workout.notes, programDayId: workout.programDayId ?? null },
      plan: null,
      gym: workout.gym ?? null,
      notes: Object.fromEntries((workout.exerciseNotes ?? []).map((n) => [n.exerciseId, { ...n }])),
      // Ausgelassene Übungen ohne Sätze bleiben als Block sichtbar (sonst ginge die Notiz beim Speichern verloren)
      order: [...new Set([...workout.sets.map((x) => x.exerciseId!), ...(workout.exerciseNotes ?? []).map((n) => n.exerciseId)])],
    };
    persistSession();
    openTraining(areaOf(session.value.sets));
    // Bearbeiten passiert direkt in den Übungs-Blöcken (WorkoutView) - kein extra Dialog.
    showReview.value = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteWorkout(workout: Workout) {
    if (workout.pending) {
      const ok = await confirm(workout.op === 'update'
        ? { title: t('history.confirm.discardChangesTitle'), message: t('history.confirm.discardChangesMessage'), confirmText: t('session.discard'), danger: true }
        : { title: t('history.confirm.discardTitle'), message: t('history.confirm.discardMessage'), confirmText: t('session.discard'), danger: true });
      if (!ok) return;
      queue.value = queue.value.filter((q) => q.clientId !== workout.clientId);
      persistQueue();
      return;
    }
    if (!online.value) { toast(t('history.toast.needsConnection'), 'error'); return; }
    const ok = await confirm({
      title: t('history.confirm.deleteTitle'),
      message: t('history.confirm.deleteMessage', { date: formatDate(workout.date), sets: tn('units.sets', workout.sets.length) }),
      confirmText: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api().del(`/api/workouts/${workout.id}`);
      history.value = history.value.filter((w) => w.id !== workout.id);
      writeJson(keys.value!.history, history.value);
      toast(t('history.toast.deleted'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  // =====================================================================
  // Trainingspläne
  // =====================================================================
  // =====================================================================
  // Export nach Obsidian (Dialog in ObsidianModal.vue)
  // =====================================================================
  const obsidianWorkout = ref<Workout | null>(null);
  function openObsidian(workout: Workout) { obsidianWorkout.value = workout; }

  // =====================================================================
  // Spiele (Match): ohne Sätze, Last = Minuten × Session-RPE
  // =====================================================================
  const emptyMatchExtras = () => ({
    position: null as string | null, teamGoals: null as number | null, opponentGoals: null as number | null, wentWell: '', toImprove: '',
    health: null as WorkoutHealth | null,
    clientId: newClientId(), // je geöffnetem Dialog eine: Ein zweiter Speicherversuch legt keine zweite Einheit an
  });
  const matchModal = ref({
    open: false, editing: null as Editing | null, date: '', minutes: 90 as number | null, rpe: null as number | null, quality: null as number | null,
    goals: null as number | null, assists: null as number | null, opponent: '', notes: '', error: '', ...emptyMatchExtras(),
  });

  /** Spiel erfassen/bearbeiten; prefill = z. B. Werte eines Workouts der Uhr (Minuten, Zeit, Distanz, Puls). */
  function openMatchModal(workout?: Workout, prefill?: { date?: string; minutes?: number; health?: WorkoutHealth | null }) {
    // Position aus dem Athletenprofil vorbelegen
    const position = (() => { try { return useAiStore().profile.position ?? null; } catch { return null; } })();
    matchModal.value = workout
      ? {
          open: true,
          editing: workout.pending ? { kind: 'pending', clientId: workout.clientId! } : { kind: 'server', id: workout.id!, clientId: workout.clientId },
          date: toLocalInput(workout.date), minutes: workout.durationSeconds ? Math.round(workout.durationSeconds / 60) : 90,
          rpe: workout.sessionRpe ?? null, quality: workout.quality ?? null, goals: workout.match?.goals ?? null, assists: workout.match?.assists ?? null,
          opponent: workout.match?.opponent ?? '', notes: workout.notes ?? '', error: '',
          position: workout.match?.position ?? null, teamGoals: workout.match?.teamGoals ?? null, opponentGoals: workout.match?.opponentGoals ?? null,
          wentWell: workout.match?.wentWell ?? '', toImprove: workout.match?.toImprove ?? '', health: workout.health ?? null, clientId: newClientId(),
        }
      : {
          open: true, editing: null, date: toLocalInput(prefill?.date ? new Date(prefill.date) : new Date()), minutes: prefill?.minutes ?? 90, rpe: null, quality: null,
          goals: null, assists: null, opponent: '', notes: '', error: '', ...emptyMatchExtras(), position, health: prefill?.health ?? null,
        };
  }

  async function saveMatch() {
    if (storing.value) return;
    const m = matchModal.value;
    const date = new Date(m.date);
    if (Number.isNaN(date.getTime())) { m.error = t('finish.errors.date'); return; }
    if (date.getTime() > Date.now() + 60 * 60 * 1000) { m.error = t('finish.errors.future'); return; }
    const minutes = Number(m.minutes);
    if (!(minutes > 0 && minutes <= 180)) { m.error = t('match.errors.minutes'); return; }
    if (!m.rpe) { m.error = t('match.errors.rpe'); return; }
    const count = (v: unknown) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(20, Math.round(Number(v)))));
    const score = (v: unknown) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(50, Math.round(Number(v)))));
    const base = {
      date: date.toISOString(),
      durationSeconds: Math.round(minutes * 60),
      sessionRpe: m.rpe,
      quality: m.quality ?? null,
      notes: m.notes.trim() ? m.notes.trim().slice(0, 500) : null,
      programDayId: null,
      workoutType: MATCH,
      sets: [] as WorkoutSet[],
      match: {
        goals: count(m.goals), assists: count(m.assists), opponent: m.opponent.trim().slice(0, 60) || null,
        position: m.position || null, teamGoals: score(m.teamGoals), opponentGoals: score(m.opponentGoals),
        wentWell: m.wentWell.trim().slice(0, 300) || null, toImprove: m.toImprove.trim().slice(0, 300) || null,
      },
      health: m.health,
      status: QueueStatus.Pending,
      attempts: 0,
      error: null,
    };
    const editing = m.editing;
    const before = queue.value;
    let saved: QueueEntry;
    if (editing?.kind === 'server') {
      saved = { ...base, op: 'update', workoutId: editing.id, clientId: editing.clientId ?? newClientId() };
      queue.value = [...queue.value.filter((q) => !(isUpdate(q) && q.workoutId === editing.id)), saved];
    } else if (editing?.kind === 'pending') {
      const existing = queue.value.find((q) => q.clientId === editing.clientId);
      saved = { ...base, op: existing?.op ?? 'create', workoutId: existing?.workoutId, clientId: editing.clientId };
      const entry = saved;
      queue.value = existing ? queue.value.map((q) => (q === existing ? entry : q)) : [...queue.value, entry];
    } else {
      saved = { ...base, clientId: m.clientId };
      queue.value = [...queue.value, saved];
    }
    if (!persistQueue() && !(await sendUnstored(saved, before))) { m.error = t('sync.storageFull'); return; }
    m.open = false;
    tab.value = 'Data';
    dataPage.value = 'history';
    await syncAndAnnounce(saved.clientId, t(editing ? 'finish.toast.updated' : 'match.toast.saved'), t(editing ? 'finish.toast.updatedOffline' : 'finish.toast.savedOffline'));
  }

  // ---------- Mannschaftstraining (Verein) ----------
  /** Typische Dauer, wenn nichts bekannt ist (Vereinstraining meist 75-105 min). */
  const TEAM_DEFAULT_MINUTES = 90;
  const lastTeamMinutes = () => {
    const last = allWorkouts.value.find((w) => w.workoutType === TEAM && w.durationSeconds);
    return last?.durationSeconds ? Math.round(last.durationSeconds / 60) : TEAM_DEFAULT_MINUTES;
  };
  const teamModal = ref({
    open: false, editing: null as Editing | null, date: '', minutes: TEAM_DEFAULT_MINUTES as number | null, rpe: null as number | null, quality: null as number | null,
    focus: null as TeamFocus | null, participation: 'full' as TeamParticipation, notes: '', error: '', health: null as WorkoutHealth | null, clientId: newClientId(),
  });

  /** Mannschaftstraining erfassen/bearbeiten; prefill = z. B. Werte eines Workouts der Uhr. */
  function openTeamModal(workout?: Workout, prefill?: { date?: string; minutes?: number; health?: WorkoutHealth | null }) {
    teamModal.value = workout
      ? {
          open: true,
          editing: workout.pending ? { kind: 'pending', clientId: workout.clientId! } : { kind: 'server', id: workout.id!, clientId: workout.clientId },
          date: toLocalInput(workout.date), minutes: workout.durationSeconds ? Math.round(workout.durationSeconds / 60) : TEAM_DEFAULT_MINUTES,
          rpe: workout.sessionRpe ?? null, quality: workout.quality ?? null,
          focus: (workout.team?.focus as TeamFocus | null | undefined) ?? null, participation: (workout.team?.participation as TeamParticipation | null | undefined) ?? 'full',
          notes: workout.notes ?? '', error: '', health: workout.health ?? null, clientId: newClientId(),
        }
      : {
          open: true, editing: null, date: toLocalInput(prefill?.date ? new Date(prefill.date) : new Date()), minutes: prefill?.minutes ?? lastTeamMinutes(),
          rpe: null, quality: null, focus: null, participation: 'full', notes: '', error: '', health: prefill?.health ?? null, clientId: newClientId(),
        };
  }

  /** Mannschaftstraining heute schon erfasst? (Erinnerung am Team-Tag ausblenden) */
  const teamLoggedToday = computed(() => {
    const d = clockDate.value;
    return allWorkouts.value.some((w) => w.workoutType === TEAM && new Date(w.date).toDateString() === d.toDateString());
  });

  const matchLoggedToday = computed(() => {
    const d = clockDate.value;
    return allWorkouts.value.some((w) => w.workoutType === MATCH && new Date(w.date).toDateString() === d.toDateString());
  });

  async function saveTeam() {
    if (storing.value) return;
    const m = teamModal.value;
    const date = new Date(m.date);
    if (Number.isNaN(date.getTime())) { m.error = t('finish.errors.date'); return; }
    if (date.getTime() > Date.now() + 60 * 60 * 1000) { m.error = t('finish.errors.future'); return; }
    const minutes = Number(m.minutes);
    if (!(minutes > 0 && minutes <= 240)) { m.error = t('team.errors.minutes'); return; }
    if (!m.rpe) { m.error = t('team.errors.rpe'); return; }
    const base = {
      date: date.toISOString(),
      durationSeconds: Math.round(minutes * 60),
      sessionRpe: m.rpe,
      quality: m.quality ?? null,
      notes: m.notes.trim() ? m.notes.trim().slice(0, 500) : null,
      programDayId: null,
      workoutType: TEAM,
      sets: [] as WorkoutSet[],
      team: { focus: m.focus, participation: m.participation },
      health: m.health,
      status: QueueStatus.Pending,
      attempts: 0,
      error: null,
    };
    const editing = m.editing;
    const before = queue.value;
    let saved: QueueEntry;
    if (editing?.kind === 'server') {
      saved = { ...base, op: 'update', workoutId: editing.id, clientId: editing.clientId ?? newClientId() };
      queue.value = [...queue.value.filter((q) => !(isUpdate(q) && q.workoutId === editing.id)), saved];
    } else if (editing?.kind === 'pending') {
      const existing = queue.value.find((q) => q.clientId === editing.clientId);
      saved = { ...base, op: existing?.op ?? 'create', workoutId: existing?.workoutId, clientId: editing.clientId };
      const entry = saved;
      queue.value = existing ? queue.value.map((q) => (q === existing ? entry : q)) : [...queue.value, entry];
    } else {
      saved = { ...base, clientId: m.clientId };
      queue.value = [...queue.value, saved];
    }
    if (!persistQueue() && !(await sendUnstored(saved, before))) { m.error = t('sync.storageFull'); return; }
    m.open = false;
    await syncAndAnnounce(saved.clientId, t(editing ? 'finish.toast.updated' : 'team.toast.saved'), t(editing ? 'finish.toast.updatedOffline' : 'finish.toast.savedOffline'));
  }

  /**
   * Workout der Uhr (Apple Health, z. B. Xiaomi über Mi Fitness) als Feld-Einheit erfassen: ein Satz "Running / Sprints"
   * mit Dauer und Distanz, Session-RPE für die Trainingslast, Uhr-Werte (Puls, Tempo, Sprints) dazu.
   */
  async function logWatchSession(w: { start: string; durationSeconds: number; distanceM?: number | null }, rpe: number, health: WorkoutHealth | null): Promise<boolean> {
    const RUN = 12;
    const ex = exerciseFor(RUN);
    const entry: QueueEntry = {
      clientId: newClientId(),
      date: new Date(w.start).toISOString(),
      workoutType: 'Football',
      durationSeconds: Math.round(w.durationSeconds),
      sessionRpe: Math.max(1, Math.min(10, Math.round(rpe))),
      quality: null,
      notes: null,
      programDayId: null,
      sets: [{
        exerciseId: RUN, exerciseName: ex?.name ?? 'Running / Sprints', trackingType: 'DistanceTime', category: 'Football', setNumber: 1,
        distance: w.distanceM && w.distanceM > 0 ? Math.round(w.distanceM) : null, time: Math.round(w.durationSeconds), isWarmup: false,
      }],
      health,
      status: QueueStatus.Pending,
      attempts: 0,
      error: null,
    };
    const before = queue.value;
    queue.value = [...before, entry];
    if (!persistQueue() && !(await sendUnstored(entry, before))) { toast(t('sync.storageFull'), 'error'); return false; }
    await syncAndAnnounce(entry.clientId, t('body.toast.sessionLogged'), t('finish.toast.savedOffline'));
    return true;
  }

  /** Uhr-Werte (Apple Health) einer schon gespeicherten Einheit setzen - nur die Werte, Sätze bleiben unberührt. */
  async function setWorkoutHealth(workoutId: number, health: WorkoutHealth): Promise<boolean> {
    try {
      await api().put(`/api/workouts/${workoutId}/health`, health);
      history.value = history.value.map((w) => (w.id === workoutId ? { ...w, health } : w));
      if (keys.value) writeJson(keys.value.history, history.value);
      return true;
    } catch (e) {
      console.warn('[health] workout', e);
      return false;
    }
  }

  // =====================================================================
  // Tägliches Befinden (Wellness) - lokal zuerst, dann PUT pro Tag
  // =====================================================================
  const wellness = ref<WellnessEntry[]>([]);
  /** «Zeig den Check-in jetzt» - einmalige Bitte an den Plan-Bereich, der sie abholt. `open` allein bleibt stehen, wenn man die Seite ohne «Abbrechen» verlässt. */
  const checkInAsked = ref(false);
  const checkIn = ref({ open: false, date: localDay(), sleep: null as number | null, energy: null as number | null, soreness: null as number | null, mood: null as number | null, sleepHours: null as number | null, note: '', busy: false });
  const todayWellness = computed(() => wellness.value.find((w) => w.date === localDay(clockDate.value)) ?? null);
  /** Wert, Einstufung gegen die eigene Norm und Gründe (lib/readiness.ts). */
  const readinessInfo = computed(() => assessReadiness(wellness.value, nights.value, localDay(clockDate.value)));
  const readinessToday = computed(() => readinessInfo.value?.value ?? null);
  const rateReadiness = computed(() => readinessScorer(nights.value));
  const readinessWeek = computed(() => weeklyAverage(wellness.value, clockDate.value, rateReadiness.value));
  const readinessDays = computed(() => readinessTrend(wellness.value, 14, clockDate.value, rateReadiness.value));
  const readinessHint = computed(() => readinessAdvice(readinessInfo.value?.level ?? null, loadInfo.value.zone));

  /** Alle Nächte mit Schlafdauer (Uhr + Check-in), älteste zuerst. */
  const nights = computed(() => sleepNights(athleteStore.daily, wellness.value));

  function persistWellness() { if (keys.value) writeJson(keys.value.wellness, wellness.value); }

  const wellnessAcks = createAckLog();
  async function loadWellness() {
    if (!keys.value) return;
    wellness.value = readJson<WellnessEntry[]>(keys.value.wellness, []);
    if (!online.value) return;
    try {
      await pushPendingWellness();
      const newer = wellnessAcks.start();
      const fresh = await api().get<WellnessEntry[]>('/api/wellness?days=1830');
      wellness.value = mergeFresh(wellness.value, fresh, (w) => w.date, newer).sort((a, b) => b.date.localeCompare(a.date));
      persistWellness();
    } catch (e) {
      if (!isNetworkError(e)) console.warn('[wellness] load failed', e);
    }
  }

  let pushingWellness: Promise<void> | null = null;
  /** Ausstehendes Befinden senden. Nie parallel: Sonst könnte ein älterer Wert nach dem neueren ankommen. */
  async function pushPendingWellness(): Promise<void> {
    while (pushingWellness) await pushingWellness;
    if (!wellness.value.some((w) => w.pending)) return;
    pushingWellness = sendWellness().finally(() => { pushingWellness = null; });
    return pushingWellness;
  }

  async function sendWellness() {
    const client = api(); // einmal: gilt nur für dieses Konto
    for (const entry of wellness.value.filter((w) => w.pending)) {
      const { date, pending: _pending, updatedAt: _updated, ...body } = entry;
      try {
        await client.put(`/api/wellness/${date}`, body);
        wellnessAcks.ack(date);
        entry.pending = false;
      } catch (e) {
        if (isNetworkError(e)) break;
        if (isTemporaryError(e)) continue; // Server wacht auf oder ist überlastet: behalten, später erneut
        // Dauerhaft abgelehnt: melden, aber die übrigen Tage nicht aufhalten
        entry.pending = false;
        toast(errorMessage(e), 'error');
      }
    }
    persistWellness();
  }

  /**
   * Befinden eintragen - für heute oder nachträglich für einen der letzten Tage (vergessen ist normal).
   * Vorhandene Werte des Tages werden geladen; Schlafdauer aus Apple Health vorbelegt, falls vorhanden.
   */
  function openCheckIn(date: string = localDay(clockDate.value)) {
    const day = date > localDay(clockDate.value) ? localDay(clockDate.value) : date;
    const entry = wellness.value.find((w) => w.date === day) ?? null;
    const watchSleep = athleteStore.daily.find((d) => d.day === day)?.sleepMinutes;
    checkInAsked.value = true;
    checkIn.value = {
      open: true, date: day, busy: false,
      // Neuer Tag: nichts vorbelegt - eine nicht angefasste Anfrage soll nicht als "mittel" zählen
      sleep: entry?.sleep ?? null, energy: entry?.energy ?? null, soreness: entry?.soreness ?? null, mood: entry?.mood ?? null,
      sleepHours: entry?.sleepHours ?? (watchSleep ? roundedWatchHours(watchSleep) : null), note: entry?.note ?? '',
    };
  }

  /** Letzte 7 Tage für die Auswahl im Formular (neueste zuerst) - mit Info, ob schon eingetragen. */
  const checkInDays = computed(() => {
    const today = localDay(clockDate.value);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(clockDate.value);
      d.setDate(d.getDate() - i);
      const date = localDay(d);
      return { date, filled: wellness.value.some((w) => w.date === date), isToday: date === today };
    });
  });
  /** Gestern vergessen? Dann Hinweis zum Nachtragen. */
  const missedYesterday = computed(() => { const y = checkInDays.value[1]; return y && !y.filled ? y.date : null; });

  function setWellnessValue(field: WellnessField, value: number) { checkIn.value[field] = value; }

  /** Erst speichern, wenn alle vier Fragen beantwortet sind. */
  const checkInReady = computed(() => WELLNESS_FIELDS.every((f) => checkIn.value[f] != null));

  async function saveCheckIn() {
    const c = checkIn.value;
    const { sleep, energy, soreness, mood } = c;
    if (sleep == null || energy == null || soreness == null || mood == null) return;
    const hours = c.sleepHours == null || (c.sleepHours as unknown) === '' ? null : Math.max(0, Math.min(24, Number(c.sleepHours)));
    const entry: WellnessEntry = {
      date: c.date, sleep, energy, soreness, mood,
      sleepHours: Number.isFinite(hours) ? hours : null, note: c.note.trim().slice(0, 200) || null, pending: true,
    };
    wellness.value = [entry, ...wellness.value.filter((w) => w.date !== entry.date)];
    persistWellness();
    c.open = false;
    toast(c.date === localDay(clockDate.value) ? t('wellness.toast.saved') : t('wellness.toast.savedFor', { date: formatDate(c.date, { weekday: 'short', day: 'numeric', month: 'short' }) }), 'success');
    await pushPendingWellness();
  }

  const progressInPlan = computed(() => programProgress(activeProgram.value, allWorkouts.value, clockDate.value));

  function dayLabel(day: ProgramDay): string {
    const last = programInfo.value?.lastByDay.get(day.id);
    return last ? t('plan.lastRelative', { when: formatRelative(last, clockDate.value) }) : t('plan.notDone');
  }

  function programNameForDay(dayId: number): string | null {
    for (const p of programs.value) {
      const day = p.days.find((d) => d.id === dayId);
      if (day) return `${trProgramName(p)} · ${trDayName(p, day)}`;
    }
    return null;
  }

  /** Plan-Tag starten: Session mit Zielvorgaben und Gewichtsvorschlägen (Double Progression). */
  async function startProgramDay(day: ProgramDay) {
    if (sessionActive.value) {
      const ok = await confirm({ title: t('plan.confirm.replaceTitle'), message: t('plan.confirm.replaceDay'), confirmText: t('plan.confirm.startDay') });
      if (!ok) return;
    }
    // Tag vor/nach dem Spiel: weniger Sätze, RPE gedeckelt (lib/matchDay.ts)
    const md = mdInfo(localDay(clockDate.value), activeProgram.value);
    const adjusted = !!md && (md.volume < 1 || md.rpeCap != null) && md.label !== 'MD';
    const targets: PlanTarget[] = day.exercises.map((x) => {
      const px = adjusted ? adjustForMd(currentPrescription(x), md) : currentPrescription(x);
      return {
        ...px,
        name: x.exerciseName,
        category: exercisesById.value.get(x.exerciseId)?.category ?? 'Gym',
        suggestion: suggestTarget(px, allWorkouts.value, clockDate.value),
      };
    });
    stopTimer();
    session.value = {
      ...EMPTY_SESSION(),
      startedAt: new Date().toISOString(),
      plan: { programId: activeProgram.value?.id, programName: activeProgram.value?.name, dayId: day.id, dayName: day.name, targets,
        md: adjusted ? { label: md!.label, volume: md!.volume, rpeCap: md!.rpeCap } : null },
    };
    persistSession();
    openTraining(targets[0]?.category === 'Football' ? 'Football' : 'Gym');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(adjusted
      ? t('md.toastAdjusted', { name: trDayName(activeProgram.value, day), when: mdWhen(md!.label), pct: Math.round((1 - md!.volume) * 100) })
      : t('plan.toast.dayStarted', { name: trDayName(activeProgram.value, day) }), 'success');
  }

  /** Geplante Einzel-Einheit starten: Vorgaben wie ein Plan-Tag (ohne Progression), danach als erledigt markiert. */
  async function startPlannedSession(p: PlannedWorkout): Promise<boolean> {
    if (sessionActive.value) {
      const ok = await confirm({ title: t('plan.confirm.replaceTitle'), message: t('plan.confirm.replaceDay'), confirmText: t('plan.confirm.startDay') });
      if (!ok) return false;
    }
    const targets: PlanTarget[] = p.exercises.map((x, i) => {
      const ex = exercisesById.value.get(x.exerciseId);
      const px: ProgramExercise = {
        id: -(i + 1), position: i, exerciseId: x.exerciseId, exerciseName: ex?.name, trackingType: ex?.trackingType, muscleGroup: ex?.muscleGroup ?? null,
        sets: x.sets, repsMin: x.repsMin ?? null, repsMax: x.repsMax ?? null, distance: x.distance ?? null, time: x.time ?? null,
        targetRpe: x.targetRpe ?? null, note: x.note ?? null,
      };
      const base = suggestTarget(px, allWorkouts.value, clockDate.value);
      // Vom Coach/Nutzer festgelegtes Gewicht gilt vor dem Vorschlag aus dem Verlauf
      const suggestion: TargetSuggestion = x.weight ? { ...base, kind: 'reference', weight: x.weight, note: '', noteKey: 'none', noteParams: undefined } : base;
      return { ...px, name: ex?.name, category: ex?.category ?? p.category, suggestion };
    });
    stopTimer();
    session.value = {
      ...EMPTY_SESSION(),
      startedAt: new Date().toISOString(),
      plan: { dayId: null, dayName: p.title, targets, plannedId: p.clientId },
    };
    persistSession();
    openTraining(p.category === 'Football' ? 'Football' : 'Gym');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(t('plan.toast.dayStarted', { name: p.title }), 'success');
    return true;
  }

  function openPlanTarget(target: PlanTarget) {
    const ex: Exercise = exercisesById.value.get(target.exerciseId) ?? {
      id: target.exerciseId, name: target.exerciseName ?? '?', category: target.category,
      muscleGroup: target.muscleGroup ?? null, trackingType: target.trackingType ?? 'WeightReps',
    };
    if (ex.category) area.value = ex.category as TrainingArea;
    openSetModal(ex);
  }

  /** Vorlage als Programm starten. true = gestartet (false: offline, abgebrochen oder Fehler). */
  async function startTemplate(template: ProgramTemplate): Promise<boolean> {
    if (!online.value) { toast(t('plan.toast.needsConnection'), 'error'); return false; }
    if (activeProgram.value) {
      const ok = await confirm({ title: t('plan.confirm.switchTitle'), message: t('plan.confirm.switchMessage', { name: trProgramName(activeProgram.value) }), confirmText: t('common.start') });
      if (!ok) return false;
    }
    try {
      await api().post(`/api/programs/templates/${encodeURIComponent(template.key)}`);
      await loadPrograms();
      toast(t('plan.toast.started', { name: templateText(template.key, 'name', template.name) }), 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    } catch (e) {
      toast(errorMessage(e), 'error');
      return false;
    }
  }

  async function activateProgram(program: TrainingProgram) {
    if (!online.value) { toast(t('common.needsConnection'), 'error'); return; }
    try {
      await api().post(`/api/programs/${program.id}/activate`);
      await loadPrograms();
      toast(t('plan.toast.activated', { name: trProgramName(program) }), 'success');
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  async function stopProgram(program: TrainingProgram) {
    const ok = await confirm({ title: t('plan.confirm.pauseTitle'), message: t('plan.confirm.pauseMessage'), confirmText: t('plan.pause') });
    if (!ok) return;
    try {
      await api().post(`/api/programs/${program.id}/deactivate`);
      await loadPrograms();
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  async function deleteProgram(program: TrainingProgram | undefined) {
    if (!program) return;
    const ok = await confirm({ title: t('plan.confirm.deleteTitle'), message: t('plan.confirm.deleteMessage', { name: trProgramName(program) }), confirmText: t('common.delete'), danger: true });
    if (!ok) return;
    try {
      await api().del(`/api/programs/${program.id}`);
      programs.value = programs.value.filter((p) => p.id !== program.id);
      writeJson(keys.value!.programs, programs.value);
      programEditor.value.open = false;
      toast(t('plan.toast.deleted'), 'success');
      void loadHistory(); // Einheiten verlieren die Verknüpfung
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  // ---------- Plan-Editor ----------
  function openProgramEditor(program: TrainingProgram | null = null) {
    if (!online.value) { toast(t('plan.toast.needsConnection'), 'error'); return; }
    programEditor.value = { open: true, draft: program ? toDraft(program) : emptyProgramDraft(), busy: false, error: '' };
  }
  function addDay() {
    const days = programEditor.value.draft.days;
    if (days.length >= 7) return;
    days.push({ id: null, name: `Day ${String.fromCharCode(65 + days.length)}`, notes: '', exercises: [] });
  }
  function removeDay(index: number) { programEditor.value.draft.days.splice(index, 1); }
  function addExerciseRow(day: DraftDay) {
    if (day.exercises.length >= 15) return;
    day.exercises.push(emptyDraftRow());
  }
  function removeExerciseRow(day: DraftDay, index: number) { day.exercises.splice(index, 1); }
  function moveExerciseRow(day: DraftDay, index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= day.exercises.length) return;
    const [row] = day.exercises.splice(index, 1);
    day.exercises.splice(to, 0, row);
  }
  function rowType(row: DraftExercise): TrackingTypeValue {
    return exercisesById.value.get(Number(row.exerciseId))?.trackingType ?? 'WeightReps';
  }

  async function saveProgram() {
    const ed = programEditor.value;
    ed.error = '';
    const payload = draftToPayload(ed.draft, exercisesById.value);
    if (payload.name.length < 2) { ed.error = t('editor.errors.name'); return; }
    const emptyDay = payload.days.find((d) => !d.exercises.length);
    if (emptyDay) { ed.error = t('editor.errors.emptyDay', { name: emptyDay.name }); return; }
    ed.busy = true;
    try {
      if (ed.draft.id) await api().put(`/api/programs/${ed.draft.id}`, payload);
      else await api().post('/api/programs', payload);
      await loadPrograms();
      ed.open = false;
      toast(t('plan.toast.saved'), 'success');
    } catch (e) {
      ed.error = errorMessage(e);
    } finally {
      ed.busy = false;
    }
  }

  // =====================================================================
  // Eigene Übungen
  // =====================================================================
  /** @param name vorbelegter Name; mit Name aus der Übungsauswahl wird die neue Übung direkt zur Einheit hinzugefügt. */
  function openCustomModal(name?: string) {
    // Auch offline möglich: die Übung wird lokal angelegt und später synchronisiert (pushLocalExercises)
    const fromPicker = typeof name === 'string';
    customModal.value = {
      open: true,
      addToWorkout: fromPicker,
      name: fromPicker ? name : search.value.trim(),
      category: area.value,
      muscleGroup: muscleFilters.value[0] ?? '',
      trackingType: area.value === 'Football' ? TrackingType.DistanceTime : TrackingType.WeightReps,
      isAssisted: false,
      perSide: false,
      busy: false,
      error: '',
    };
  }

  /** Eigene Übung nachträglich als "unterstützt" oder "pro Seite" markieren (z. B. selbst angelegtes "Gravitron"). */
  async function updateExerciseFlags(ex: Exercise, flags: { isAssisted?: boolean; perSide?: boolean }) {
    if (!ex.isCustom) return;
    const apply = (e: Exercise) => (e.id === ex.id ? { ...e, ...flags } : e);
    const before = exercises.value;
    exercises.value = exercises.value.map(apply);
    writeJson(keys.value!.exercises, exercises.value);
    if (isLocalExerciseId(ex.id)) return; // wird mit der Übung später angelegt
    try {
      const saved = await api().patch<Exercise>(`/api/exercises/${ex.id}`, flags);
      exercises.value = exercises.value.map((e) => (e.id === saved.id ? { ...e, ...saved } : e));
      writeJson(keys.value!.exercises, exercises.value);
    } catch (e) {
      exercises.value = before;
      writeJson(keys.value!.exercises, exercises.value);
      toast(errorMessage(e), 'error');
    }
  }

  async function saveCustomExercise() {
    const m = customModal.value;
    m.error = '';
    if (m.name.trim().length < 2) { m.error = t('custom.errors.name'); return; }
    m.busy = true;
    try {
      let created: Exercise;
      const body = {
        name: m.name.trim(), category: m.category, muscleGroup: m.muscleGroup.trim() || null, trackingType: m.trackingType,
        isAssisted: m.trackingType === TrackingType.WeightReps && m.isAssisted, perSide: m.perSide,
      };
      try {
        created = await api().post<Exercise>('/api/exercises', body);
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        // Offline (z. B. Gym-WLAN mit Login-Seite): lokal anlegen, später synchronisieren.
        // Gleiche Regel wie der Server: Namen dürfen nicht doppelt sein (sonst hinge die Einheit später fest).
        online.value = false;
        if (exercises.value.some((x) => x.name.toLowerCase() === body.name.toLowerCase())) { m.error = t('custom.errors.exists', { name: body.name }); return; }
        created = { id: localExerciseId(exercises.value), name: body.name, category: body.category, muscleGroup: body.muscleGroup ?? '', trackingType: body.trackingType, isCustom: true, isAssisted: body.isAssisted, perSide: body.perSide } as Exercise;
        toast(t('custom.toast.offline', { name: created.name }), 'info');
      }
      exercises.value = [...exercises.value, created];
      writeJson(keys.value!.exercises, exercises.value);
      m.open = false;
      search.value = '';
      area.value = created.category as TrainingArea;
      if (!isLocalExerciseId(created.id)) toast(t('custom.toast.created', { name: created.name }), 'success');
      if (m.addToWorkout) addExercises([created.id]);
      else openSetModal(created);
    } catch (e) {
      m.error = errorMessage(e);
    } finally {
      m.busy = false;
    }
  }

  /** Vom KI-Coach angelegte Übungen sofort im Katalog zeigen (Server hat sie schon gespeichert). */
  function rememberExercises(list: readonly Exercise[]) {
    if (!list.length) return;
    const ids = new Set(list.map((x) => x.id));
    exercises.value = [...exercises.value.filter((x) => !ids.has(x.id)), ...list];
    if (keys.value) writeJson(keys.value.exercises, exercises.value);
  }

  /** Eigene Übung löschen; confirmed = ohne Rückfrage (z. B. "Rückgängig" im Coach-Chat). true = gelöscht. */
  async function deleteCustomExercise(ex: Exercise, opts?: { confirmed?: boolean }): Promise<boolean> {
    // Noch nicht synchronisierte Sätze (laufende Einheit oder Warteschlange) brauchen die Übung - sonst lehnt der
    // Server die ganze Einheit ab.
    const usedUnsynced = session.value.sets.some((x) => x.exerciseId === ex.id) || queue.value.some((q) => q.sets.some((x) => x.exerciseId === ex.id));
    if (usedUnsynced) { toast(t('custom.toast.inUse', { name: ex.name }), 'error'); return false; }
    const ok = opts?.confirmed || await confirm({ title: t('custom.confirm.title'), message: t('custom.confirm.message', { name: ex.name }), confirmText: t('common.delete'), danger: true });
    if (!ok) return false;
    try {
      if (!isLocalExerciseId(ex.id)) await api().del(`/api/exercises/${ex.id}`);
      exercises.value = exercises.value.filter((e) => e.id !== ex.id);
      favorites.value = favorites.value.filter((id) => id !== ex.id);
      writeJson(keys.value!.exercises, exercises.value);
      closeSetModal();
      toast(t('custom.toast.deleted'), 'success');
      return true;
    } catch (e) {
      toast(errorMessage(e), 'error');
      return false;
    }
  }

  // =====================================================================
  // Pausentimer
  // =====================================================================
  /** Meldung "Pause geschlossen": höchstens eine, und weg, sobald sie nicht mehr passt (neue Pause, Training beendet). */
  let restToast = 0;
  function startTimer(seconds: number) {
    ui.dismiss(restToast);
    timer.value = { endAt: Date.now() + seconds * 1000, duration: seconds };
    persistTimer();
  }
  function adjustTimer(delta: number) {
    if (!timer.value.endAt) return;
    timer.value = { endAt: timer.value.endAt + delta * 1000, duration: Math.max(1, timer.value.duration + delta) };
    persistTimer();
    checkTimer();
  }
  function stopTimer() {
    ui.dismiss(restToast);
    timer.value = { endAt: null, duration: 0 };
    persistTimer();
  }
  /** Pause vom Nutzer geschlossen: "Zurückholen" setzt das alte Ende wieder (die Pause lief ja weiter). */
  function dismissTimer() {
    const old = timer.value;
    if (!old.endAt) return;
    stopTimer();
    restToast = toast(t('timer.restClosed'), 'info', { label: t('timer.restore'), run: () => {
      if (timer.value.endAt || !user.value) return; // inzwischen läuft die nächste Pause
      timer.value = old;
      persistTimer();
      checkTimer();
    } });
  }
  // Vorlauf vor dem Pausen-Ende: Musik leiser, leise 3-2-1 (lib/signals.ts)
  const restSignal = createSignalScheduler();
  watch(() => [timer.value.endAt, settings.value.sound, settings.value.duckMusic, settings.value.countdown] as const, ([endAt]) => {
    restSignal.plan(endAt, { sound: settings.value.sound, duck: settings.value.duckMusic, countdown: settings.value.countdown });
  }, { immediate: true }); // auch nach dem Neuladen mit laufendem Timer

  function checkTimer() {
    if (!timer.value.endAt || Date.now() < timer.value.endAt) return;
    const lateBy = Date.now() - timer.value.endAt;
    stopTimer();
    // Alarm nur, wenn das Ende "live" erlebt wurde (nicht nach Stunden im Hintergrund).
    if (lateBy < 60_000) {
      playRestAlarm({ sound: settings.value.sound, vibration: settings.value.vibration });
      restSignal.signalled();
      if (settings.value.vibration) alarmHaptic();
      toast(t('timer.over'), 'success');
    }
  }

  function updateWakeLock() {
    const keepOn = settings.value.wakeLock && sessionActive.value;
    void wakeLock.set(keepOn);
    void setKeepAwake(keepOn);
  }

  // =====================================================================
  // Auswertungen
  // =====================================================================
  function selectDefaultProgress() {
    // Meistgeloggte Übung vorauswählen
    const top = [...records.value.values()].sort((a, b) => b.sessions - a.sessions)[0];
    if (top) progress.value.key = top.key;
  }

  function openProgress(key: string) {
    tab.value = 'Data';
    dataPage.value = 'progress';
    progress.value.key = key;
  }

  function setBadges(workout: Workout, index: number) {
    return prInfo.value.badges.get(`${workoutKey(workout)}#${index}`) ?? [];
  }

  // =====================================================================
  // Einstellungen / Konto
  // =====================================================================
  function openSettings() {
    settingsPage.value = null;
    settingsOpen.value = true;
    deleteAccount.value = { open: false, password: '', busy: false, error: '' };
    openSecurity('');
    void loadProfile();
    void loadAuthOptions();
  }

  function exportData(format: 'csv' | 'json') {
    const extras = { routines: routinesStore.routines, plannedWorkouts: plannedStore.items, fitnessTests: athleteStore.tests, daily: athleteStore.daily };
    const hasExtras = extras.routines.length > 0 || extras.plannedWorkouts.length > 0;
    if (!allWorkouts.value.length && (format === 'csv' || !hasExtras)) { toast(t('settings.nothingToExport'), 'error'); return; }
    if (format === 'csv') exportCsv(user.value!.username, allWorkouts.value);
    else exportJson(user.value!.username, allWorkouts.value, extras);
  }

  async function confirmDeleteAccount() {
    const d = deleteAccount.value;
    d.error = '';
    if (!d.password) { d.error = t('settings.errors.password'); return; }
    d.busy = true;
    try {
      await api().del('/api/auth/account', { password: d.password });
      if (keys.value) Object.values(keys.value).forEach(remove);
      toast(t('settings.toast.accountDeleted'), 'success');
      clearAuth();
    } catch (e) {
      d.error = errorMessage(e);
    } finally {
      d.busy = false;
    }
  }

  // =====================================================================
  // Service Worker (Offline + Update-Hinweis)
  // =====================================================================
  function registerServiceWorker() {
    // App: Dateien kommen aus dem App-Paket, Updates über TestFlight/App Store - kein Service Worker.
    if (!('serviceWorker' in navigator) || import.meta.env.DEV || isNative()) return;
    // Nur neu laden, wenn der Nutzer das Update bestätigt hat (nicht bei der allerersten Installation).
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadOnControllerChange) window.location.reload();
    });
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      if (registration.waiting && navigator.serviceWorker.controller) updateWorker.value = registration.waiting;
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) updateWorker.value = worker;
        });
      });
      // Beim Zurückkehren in die App nach Updates suchen.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    }).catch((e: unknown) => console.warn('[sw] registration failed', e));
  }

  function applyUpdate() {
    if (!updateWorker.value) return;
    reloadOnControllerChange = true;
    updateWorker.value.postMessage({ type: 'SKIP_WAITING' });
  }

  // =====================================================================
  // Layer (Dialoge) schließen
  // =====================================================================
  function closeTopLayer() {
    if (ui.dialog.open) return ui.resolveDialog(false);
    // Jedes Bottom-Sheet (v-sheet-drag) - auch die ohne eigenen Eintrag unten (Match, Übungsauswahl, Zusammenfassung, Planer ...)
    if (closeTopSheet()) return;
    if (goalsStore.draft.open) return goalsStore.closeGoal();
    if (routinesStore.editor.open) return routinesStore.close();
    if (routinesStore.detailId) return routinesStore.closeDetail();
    if (routinesStore.libraryOpen) return routinesStore.closeLibrary();
    if (routinesStore.playerId) return routinesStore.closePlayer();
    // Testtag: während eines Ausdauertests nicht per Escape schließen (der Spieler fragt selbst nach)
    if (athleteStore.testDayOpen) return Object.values(athleteStore.testDay?.endurance ?? {}).some((e) => e?.running) ? undefined : athleteStore.closeTestDay();
    if (plannedStore.editor.open) return plannedStore.close();
    if (exerciseInfo.value) { exerciseInfo.value = null; return; }
    if (finishModal.value.open) { finishModal.value.open = false; return; }
    if (programEditor.value.open) { programEditor.value.open = false; return; }
    if (setModal.value.open) return closeSetModal();
    if (customModal.value.open) { customModal.value.open = false; return; }
    if (obsidianWorkout.value) { obsidianWorkout.value = null; return; }
    if (showReview.value) { showReview.value = false; return; }
    if (settingsOpen.value) { settingsOpen.value = false; return; }
    if (sortOpen.value) sortOpen.value = false;
  }

  function closeAllLayers() {
    if (ui.dialog.open) ui.resolveDialog(false);
    goalsStore.closeGoal();
    routinesStore.close();
    routinesStore.closeDetail();
    plannedStore.close();
    exerciseInfo.value = null;
    setModal.value.open = false;
    customModal.value.open = false;
    finishModal.value.open = false;
    programEditor.value.open = false;
    showReview.value = false;
    settingsOpen.value = false;
    sortOpen.value = false;
  }

  // =====================================================================
  // Watcher + Start
  // =====================================================================
  watch(() => (settings.value.expertTerms ? (settings.value.useRir ? 'rir' : 'rpe') : 'words'), (scale) => { effortScale.value = scale; }, { immediate: true, flush: 'sync' });
  watch(settings, (value) => { writeJson(Keys.settings, value); updateWakeLock(); }, { deep: true });
  watch(sessionActive, updateWakeLock);
  // Suche im Katalog: Namen aller Sprachen nachladen (Suchindex rechnet danach neu)
  watch(search, (q) => { if (q.trim()) void loadAllLocales(); });
  watch(dataPage, (value) => { if (value === 'progress' && !progress.value.key) selectDefaultProgress(); });
  // Läuft eine Einheit (gerade begonnen oder nach einem Neustart der App wieder da): vom Startbildschirm direkt zu ihr
  watch(sessionActive, (active) => { if (active && tab.value === 'Home') openTraining(areaOf(session.value.sets.length ? session.value.sets : session.value.plan?.targets ?? [])); });
  watch(area, () => { muscleFilters.value = []; });
  watch(tab, (value, before) => {
    muscleFilters.value = [];
    if (before === 'Data') dataPage.value = null; // beim nächsten Öffnen wieder die Kacheln, wie im Plan die Woche
    if (value === 'Plan' && online.value) void loadPrograms();
    if (value === 'Data' && online.value) void loadHistory();
  });
  // Neue Übung: erste Kennzahl, zu der es auch Werte gibt (Weitsprung ohne Zeit -> Distanz statt leerem Tempo)
  watch(() => progress.value.key, (key) => {
    const options = progressMetrics.value;
    progress.value.metric = (options.find((m) => exerciseSeries(allWorkouts.value, key, m.key).length > 0) ?? options[0])?.key ?? '';
  });

  let started = false;
  /** Einmalig beim Mount der App: Listener, Takte, Service Worker, gespeicherte Anmeldung. */
  async function init() {
    if (started) return;
    started = true;
    const savedSettings = readJson<Partial<Settings> | null>(Keys.settings, null);
    // Einstellungen aus der Zeit vor dem Schalter: dort stand immer RPE - das bleibt so
    settings.value = { ...DEFAULT_SETTINGS, expertTerms: savedSettings !== null, ...savedSettings };
    // Ältere Versionen haben auch ein leeres Feld gespeichert
    settings.value.restGym = restSeconds(settings.value.restGym, DEFAULT_SETTINGS.restGym);
    settings.value.restField = restSeconds(settings.value.restField, DEFAULT_SETTINGS.restField);

    let lateTimer: ReturnType<typeof setTimeout> | undefined;
    watch(() => otherUnsent.value > 0, (open) => {
      clearTimeout(lateTimer);
      if (open) lateTimer = setTimeout(() => { otherUnsentLate.value = true; }, 4000);
      else otherUnsentLate.value = false;
    });
    window.addEventListener('online', () => { online.value = true; void refreshAll(); });
    window.addEventListener('offline', () => { online.value = false; });
    // Anderes Konto in einem anderen Tab: neu laden, dieser Tab zeigt dann dasselbe Konto. Nicht Gesendetes bleibt beim alten.
    window.addEventListener('storage', (e) => { if (e.key === Keys.user && otherTabSwitched()) window.location.reload(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        now.value = Date.now();
        clock.value = Date.now();
        kickSync();
      }
    });
    // In-App-Browser (Telegram, Instagram) und iOS melden das Zurückkehren nicht immer per visibilitychange.
    window.addEventListener('pageshow', kickSync);
    window.addEventListener('focus', kickSync);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTopLayer(); });

    // Sekundentakt nur, wenn etwas läuft und die App sichtbar ist (Einheit, Pause) - sonst kein Re-Rendern im Leerlauf.
    // Beim Zurückkehren setzt der visibilitychange-Handler oben die Zeit sofort.
    setInterval(() => {
      if (document.visibilityState === 'visible' && (session.value.startedAt || timer.value.endAt)) now.value = Date.now();
      checkTimer();
    }, 500);
    setInterval(() => { clock.value = Date.now(); }, 60_000);
    // Hintergrund-Sync jede Minute, falls etwas offen ist.
    setInterval(kickSync, 60_000);

    registerServiceWorker();

    handleLinkParams();

    // App: Tokens aus dem App-Speicher lesen, bevor der erste Request rausgeht.
    await loadNativeSession();

    // Angemeldet ist, wer einen gespeicherten Nutzer hat (Cookies sind für JS unsichtbar).
    // Ältere App-Versionen: Nutzer aus dem alten Token lesen - der Token wird beim Refresh gegen Cookies getauscht.
    const storedUser = readJson<AuthUser>(Keys.user);
    const legacy = readLegacyToken();
    const decoded = legacy ? decodeToken(legacy) : null;
    const restored = storedUser?.userId ? storedUser : decoded?.userId ? { userId: decoded.userId, username: decoded.username ?? '' } : null;
    if (restored) {
      user.value = restored;
      hydrate();
      booting.value = false;
      await refreshAll({ refreshToken: true });
      return;
    }
    removeLegacyToken();
    booting.value = false;
    void loadAuthOptions();
  }

  /** Links aus E-Mails: ?reset=<token> (neues Passwort) und ?verify=<token> (Adresse bestätigen). */
  function handleLinkParams() {
    const params = new URLSearchParams(window.location.search);
    // App-Verknüpfung "Training starten" (manifest.json shortcuts, Android: lange auf das Icon drücken)
    if (params.get('start') === 'workout') {
      window.history.replaceState(null, '', window.location.pathname);
      let done = false;
      const stop = watch(isAuthenticated, (signedIn) => {
        if (!signedIn || done) return;
        done = true;
        queueMicrotask(() => stop());
        if (!sessionActive.value) openPicker();
      }, { immediate: true });
    }
    const reset = params.get('reset');
    const verify = params.get('verify');
    if (!reset && !verify) return;
    window.history.replaceState(null, '', window.location.pathname); // Token nicht in der Adresszeile/History lassen
    if (reset) {
      resetToken.value = reset;
      setAuthMode('reset');
    }
    if (verify) {
      api().post('/api/auth/email/verify', { token: verify })
        .then(() => { toast(t('auth.toast.emailConfirmed'), 'success'); if (isAuthenticated.value) void loadProfile(); })
        .catch((e: unknown) => toast(isNetworkError(e) ? t('auth.toast.openLinkOnline') : errorMessage(e), 'error'));
    }
  }

  // =====================================================================
  // Konto-Sicherheit (Einstellungen)
  // =====================================================================
  function openSecurity(section: 'password' | 'email' | 'codes' | '') {
    security.value = { section, current: '', next: '', email: profile.value?.email ?? '', busy: false, error: '', notice: '' };
  }

  async function securityAction(run: () => Promise<string | void>) {
    const s = security.value;
    s.error = '';
    s.notice = '';
    if (!online.value) { s.error = t('common.needsConnection'); return; }
    s.busy = true;
    try {
      const notice = await run();
      if (notice) s.notice = notice;
      await loadProfile();
    } catch (e) {
      s.error = errorMessage(e);
    } finally {
      s.busy = false;
    }
  }

  const changePassword = () => securityAction(async () => {
    const s = security.value;
    if (s.next.length < 8) throw new Error(t('security.errors.passwordShort'));
    await api().post('/api/auth/password', { currentPassword: s.current, newPassword: s.next });
    s.current = '';
    s.next = '';
    s.section = '';
    toast(t('security.toast.passwordChanged'), 'success');
  });

  const saveEmail = (remove = false) => securityAction(async () => {
    const s = security.value;
    await api().put('/api/auth/email', { email: remove ? '' : s.email, password: s.current });
    s.current = '';
    if (remove) { s.section = ''; toast(t('security.toast.emailRemoved'), 'success'); return; }
    return t('security.emailSent', { email: s.email.trim().toLowerCase() });
  });

  const regenerateRecoveryCodes = () => securityAction(async () => {
    const s = security.value;
    const result = await api().post<{ codes: string[] }>('/api/auth/recovery-codes', { password: s.current });
    s.current = '';
    s.section = '';
    recoveryCodes.value = result.codes;
  });

  async function logoutEverywhere() {
    const unsent = keys.value ? countUnsent(keys.value) : 0;
    const ok = await confirm({ title: t('security.confirm.title'), message: unsent ? `${t('security.confirm.message')} ${tn('settings.confirm.unsyncedMessage', unsent)}` : t('security.confirm.message'), confirmText: t('security.confirm.action'), danger: true });
    if (!ok) return;
    try {
      await api().post('/api/auth/logout-all');
      settingsOpen.value = false;
      clearAuth();
      toast(t('security.toast.loggedOutAll'), 'success');
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  function dismissRecoveryCodes() { recoveryCodes.value = null; }

  return {
    // Zustand
    user, authMode, authForm, authBusy, serverWaking, authError, authFields, authNotice, authOptions, resetToken, recoveryCodes, booting, security,
    online, syncing, updateWorker,
    exercises, history, favorites, queue, loadingExercises, loadingHistory, programs, templates, loadingPrograms, programEditor, expandedDay,
    tab, area, openTraining, dataPage, search, sortMode, sortOpen, muscleFilters,
    session, showReview, finishModal, setModal, customModal,
    gyms, mainGym, currentGym, sessionGym, addGym, removeGym, makeMainGym, setSessionGym, gymRecords, recordKeyFor,
    noteSheetFor, openNoteSheet, closeNoteSheet, setExerciseNote, liveSessionForAi, applyWorkoutChange, switchHoldSide, updateExerciseFlags,
    settingsOpen, settings, profile, deleteAccount,
    timer, now, clock,
    historyFilter, historyLimit, progress, weeklyMetric, selectedDay,
    // Abgeleitet
    isAuthenticated, keys, exercisesById, allWorkouts, records, prInfo, usage, clockDate,
    calendarFocus, openCalendarDay, activeProgram, otherPrograms, programInfo, nextPlanKicker, loadInfo, loadZone, planTargets, planProgress, exerciseGroups,
    planWeek, isDeloadNow, currentPrescription, templateFilter, filteredTemplates,
    rememberExercises, matchModal, openMatchModal, saveMatch, teamModal, openTeamModal, saveTeam, teamLoggedToday, matchLoggedToday, setWorkoutHealth, logWatchSession, wellness, nights, checkIn, checkInAsked, todayWellness, readinessInfo, readinessToday, readinessWeek, readinessDays, readinessHint, checkInReady,
    loadWellness, pushPendingWellness, openCheckIn, setWellnessValue, saveCheckIn, checkInDays, missedYesterday, progressInPlan,
    pendingCount, unsentCount, shownUnsent, failedCount, syncState, syncAll, storing,
    categoryExercises, availableMuscleGroups, allMuscleGroups, filteredExercises, sortLabel,
    sessionActive, hasSets, isEditing, finishLoad, sessionElapsed, sessionGroups, sessionSummary,
    workoutBlocks, ghostDraft, picker, obsidianWorkout, openObsidian, pickerResults, pickerMuscles, searchExercises,
    exerciseInfo, openExerciseInfo, closeExerciseInfo, holdTimer, startHold, closeHoldTimer, cancelHold, adjustHold, logHold,
    lastLogged, rpePrompt, completeBlock, reopenBlock, setSetRpe, dismissRpePrompt, deleteSessionSet,
    setSchedule, todayPlan, recovery, sessionRecovery, startLine, summary, closeSummary, coach, planBuilder, planChoices, newcomer, historyKnown, openPlanBuilder, startPlanChoice,
    addExercises, removeBlock, moveBlock, reorderBlock, openReplace, replaceBlock, replaceSuggestions, setGhostValue, stepGhost, toggleGhostWarmup, quickLog, openPicker, togglePicked, addFromCatalog, confirmPicker, startWorkout, exerciseFor,
    modalEx, modalType, modalKey, modalRecord, modalPrevious, modalSessionSets, modalTarget, modalE1RM, modalIntensity,
    modalZone, modalSpeed, modalSpeedVsBest, modalIsNewPR,
    timerActive, timerLeft, timerProgress,
    weekly, kpis, muscleSplit, recentPRs, filteredHistory, visibleHistory,
    progressOptions, progressRecord, progressMetrics, progressMetric, progressSeries, progressDelta,
    recordList, heatmap, selectedDayWorkouts, activeDaysLast30,
    homeOnly, pickerZones, pickerFamily, pickerGroups, togglePickerZone, pairingsOf,
    // Aktionen
    init, api, submitAuth, toggleAuthMode, setAuthMode, loadAuthOptions, fieldError, logout, clearAuth, refreshAll,
    openSecurity, changePassword, saveEmail, regenerateRecoveryCodes, logoutEverywhere, dismissRecoveryCodes,
    loadExercises, loadHistory, loadPrograms, loadTemplates, loadFavorites, loadProfile,
    syncNow, retryEntry, toggleFavorite, toggleMuscleFilter, selectSort, lastSetLabel,
    planTargetFor, openSetModal, closeSetModal, step, setWeightByPercentage, copyPrevious, saveSet,
    editSessionSet, removeSessionSet, abortSession, finishSession, confirmFinish, repeatWorkout, editWorkout, deleteWorkout,
    dayLabel, programNameForDay, startProgramDay, openPlanTarget, startTemplate, activateProgram, stopProgram, deleteProgram,
    openProgramEditor, addDay, removeDay, addExerciseRow, removeExerciseRow, moveExerciseRow, rowType, saveProgram,
    openCustomModal, saveCustomExercise, deleteCustomExercise,
    startTimer, adjustTimer, stopTimer, dismissTimer, openProgress, setBadges,
    openSettings, settingsPage, exportData, confirmDeleteAccount, applyUpdate, closeTopLayer,
  };
});

// Kleine Anzeige-Helfer ohne Zustand - in Komponenten direkt importierbar.
export function trackingLabel(type: TrackingTypeValue): string {
  return ({ WeightReps: 'Weight × Reps', DistanceTime: 'Distance + Time', Duration: 'Duration', Cardio: 'Cardio' } as const)[type] ?? type;
}
export function setLabel(sets: readonly WorkoutSet[], n: number): string {
  if (sets[n]?.isWarmup) return t('history.warmupShort');
  return t('history.setLabel', { n: sets.slice(0, n + 1).filter((x) => !x.isWarmup).length });
}
export const sessionRpeLabel = (value: number | null | undefined) => (SESSION_RPE.some((r) => r.value === value) ? tDynamic(`rpe.${value}`, '') : '');
export function zoneClass(tone: string): string {
  return ({
    green: 'text-emerald-400 border-emerald-400/30 bg-emerald-400/10',
    orange: 'text-orange-300 border-orange-400/30 bg-orange-400/10',
    red: 'text-red-400 border-red-500/40 bg-red-500/10',
    blue: 'text-accent border-accent/30 bg-accent/10',
  } as Record<string, string>)[tone] ?? 'text-slate-400 border-white/10 bg-white/5';
}
export function badgeClass(tone: string): string {
  return ({
    gold: 'text-yellow-400 bg-yellow-400/10 border-yellow-400/30',
    orange: 'text-orange-400 bg-orange-400/10 border-orange-400/30',
    green: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/30',
  } as Record<string, string>)[tone] ?? 'text-accent bg-accent/10 border-accent/30';
}
export function toastClass(tone: string): string {
  return ({
    success: 'border-emerald-400/40 text-emerald-300',
    error: 'border-red-400/40 text-red-300',
    gold: 'border-yellow-400/50 text-yellow-300',
  } as Record<string, string>)[tone] ?? 'border-accent/40 text-accent';
}
export function workoutStats(workout: Workout): string {
  if (workout.workoutType === MATCH || workout.workoutType === TEAM) {
    const minutes = Math.round((workout.durationSeconds ?? 0) / 60);
    return t('match.summary', { minutes, rpe: workout.sessionRpe ?? '-', load: workout.sessionRpe ? workout.sessionRpe * minutes : 0 });
  }
  const s = summarizeWorkout(workout);
  const parts: string[] = [];
  if (s.volume > 0) parts.push(t('history.vol', { kg: formatNumber(s.volume, 0) }));
  if (s.distance > 0) parts.push(`${formatNumber(s.distance, 0)} ${t('units.m')}`);
  if (s.durationWork > 0) parts.push(t('history.work', { time: formatClock(s.durationWork) }));
  parts.push(s.warmups ? t('history.setsWarmups', { working: s.workingSets, warmups: s.warmups }) : tn('units.sets', s.sets));
  if (s.load > 0) parts.push(t('history.load', { load: s.load }));
  return parts.join(' · ');
}
export function recordHeadline(r: ExerciseRecord): string {
  // Unterstützte Maschine: geringste Hilfe (mit Wdh.) ist der Rekord, nicht das größte Gewicht
  if (r.isAssisted) return r.minAssist ? `−${formatNumber(r.minAssist.value, 2)} ${t('units.kg')} × ${r.minAssist.reps}` : '--';
  switch (r.trackingType) {
    case TrackingType.Cardio:
      return r.longest ? formatClock(Math.round(r.longest.value)) : r.maxDistance ? `${formatNumber(r.maxDistance.value / 1000, 2)} ${t('units.km')}` : '--';
    case TrackingType.DistanceTime:
      return r.topSpeed ? `${formatNumber(msToKmh(r.topSpeed.value))} ${t('units.kmh')}` : r.maxDistance ? `${formatNumber(r.maxDistance.value)} ${t('units.m')}` : '--';
    case TrackingType.Duration:
      return r.longest ? formatSeconds(r.longest.value) : '--';
    default:
      return r.maxWeight ? `${formatNumber(r.maxWeight.value, 2)} ${t('units.kg')}` : '--';
  }
}
export function prValue(event: { field: string; value: number; weight?: number }): string {
  switch (event.field) {
    case 'topSpeed': return `${formatNumber(msToKmh(event.value))} ${t('units.kmh')}`;
    case 'maxDistance': return `${formatNumber(event.value)} ${t('units.m')}`;
    case 'longest': return (event.weight ? `${formatNumber(event.weight, 2)} ${t('units.kg')} · ` : '') + formatSeconds(event.value);
    case 'minAssist': return `−${formatNumber(event.value)} ${t('units.kg')}`;
    default: return `${formatNumber(event.value)} ${t('units.kg')}`;
  }
}
export function heatTitle(day: { future: boolean; date: string; sessions: number; sets: number }): string {
  if (day.future) return '';
  return t('calendar.dayTitle', { date: formatDate(day.date), summary: day.sessions ? t('calendar.daySummary', { workouts: tn('units.workouts', day.sessions), sets: tn('units.sets', day.sets) }) : t('calendar.restDay') });
}
