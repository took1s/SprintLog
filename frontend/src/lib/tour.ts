// Rundgang mit dem Coach: vier Schritte, jeder zeigt auf eine ECHTE Taste der Oberfläche. Texte liegen fertig in i18n (keine KI, geht offline).
export type TourTab = 'Home' | 'Training' | 'Plan' | 'Data';
export type TourStepId = 'start' | 'log' | 'plan' | 'progress';
export interface TourStep { id: TourStepId; tab: TourTab; /** Erstes sichtbares Element gewinnt. */ targets: readonly string[] }

export const TOUR: readonly TourStep[] = [
  { id: 'start', tab: 'Home', targets: ['.start-panel .today-cta', '[data-test=start-plan]'] },
  // Läuft gerade eine Einheit, gibt es den Haken schon - sonst die Hantelscheibe, die sie startet
  { id: 'log', tab: 'Training', targets: ['[data-test=log-ghost]', '.plate-hub'] },
  { id: 'plan', tab: 'Plan', targets: ['[data-test=open-builder]', '[data-test=schedule-edit]', '[data-test=week-schedule]'] },
  { id: 'progress', tab: 'Data', targets: ['[data-test=coach-ask]', '[data-test=main-tabs] [aria-selected=true]'] },
];

export interface Box { top: number; left: number; width: number; height: number }

/** Ganz im Bild? Nachgeladene Blöcke können die Taste wieder hinausschieben. */
export const inView = (box: Box, viewport: number): boolean => box.top >= 0 && box.top + box.height <= viewport;

/** Sprechblase dorthin, wo mehr Platz ist: unter die Taste, wenn sie in der oberen Hälfte liegt, sonst darüber. */
export const bubbleBelow = (box: Box | null, viewport: number): boolean => !box || box.top + box.height / 2 < viewport / 2;
