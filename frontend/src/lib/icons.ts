// Pfade der Linien-Symbole (24er Raster, Strichstärke 2).
// Der Coach hat bewusst eine Trillerpfeife statt der üblichen "KI-Funken": er ist ein Trainer, kein Zauber.

export const ICONS = {
  /** Haus */
  home: ['M4 11l8-7 8 7', 'M6 9.5V20h12V9.5', 'M10 20v-5.5h4V20'],
  /** Hantel */
  gym: ['M6.5 7v10', 'M17.5 7v10', 'M3.5 9.5v5', 'M20.5 9.5v5', 'M6.5 12h11'],
  /** Spielfeld von oben: Mittellinie und Mittelkreis */
  field: ['M3 5.5h18v13H3z', 'M12 5.5v13', 'M14.5 12a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0z'],
  /** Kalender mit Haken */
  plan: ['M4 6h16v14H4z', 'M4 10h16', 'M8.5 3v4', 'M15.5 3v4', 'M9 15l2 2 4-4'],
  /** Balken */
  data: ['M5 20v-7', 'M12 20V5', 'M19 20v-11'],
  /** Trillerpfeife: Kammer, Mundstück, Kugel */
  coach: ['M14 15a5 5 0 1 1-10 0a5 5 0 1 1 10 0z', 'M9 10V8h12v3.5h-8.4', 'M9 15h.01'],
  /** Kreispfeil: noch einmal */
  repeat: ['M5 12a7 7 0 1 0 2-5L4 10', 'M4 5v5h5'],
  plus: ['M12 5v14', 'M5 12h14'],
  /** Ball */
  match: ['M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0z', 'M12 8l4 3-1.5 4.5h-5L8 11z', 'M12 8V3.2', 'M16 11l4.4-1.5', 'M14.5 15.5l2.6 3.8', 'M9.5 15.5l-2.6 3.8', 'M8 11L3.6 9.5'],
  search: ['M17 11a6 6 0 1 1-12 0a6 6 0 1 1 12 0z', 'M16 16l4 4'],
  forward: ['M9 6l6 6-6 6'],
  download: ['M12 4v11', 'M7.5 11l4.5 4.5 4.5-4.5', 'M5 20h14'],
  back: ['M15 5l-7 7 7 7'],
  /** Kopf und Schultern */
  person: ['M15.5 8a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0z', 'M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5'],
  /** Mond */
  look: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'],
  /** Glocke */
  bell: ['M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z', 'M10 21h4'],
  /** Schloss */
  lock: ['M5.5 11h13v9h-13z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  settings: ['M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z', 'M15 12a3 3 0 11-6 0 3 3 0 016 0z'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;
