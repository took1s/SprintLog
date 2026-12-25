// -15/+15 s für alle Timer (Halten, Routine, Pause): eine Regel für alle Stellen.
export const TIMER_STEP = 15;
/** Länger braucht niemand; schützt vor versehentlichem Dauertippen. */
export const MAX_TIMER = 3600;

/** Kürzen nur, wenn danach noch Zeit bleibt - sonst würde "-15" den Satz ungewollt beenden. */
export const canAdjust = (leftSeconds: number, delta: number): boolean => leftSeconds + delta > 0 && leftSeconds + delta <= MAX_TIMER;
