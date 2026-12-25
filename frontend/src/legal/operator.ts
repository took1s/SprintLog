// Angaben des Betreibers für Impressum und Datenschutz. Hier - und nur hier - trägt der Betreiber sie ein.
// null = noch offen: auf den Seiten steht dann ein deutlich sichtbarer Platzhalter in eckigen Klammern.
//
// Vor der Veröffentlichung: alles ausfüllen, die Texte juristisch prüfen lassen, dann draft auf false.

export interface Operator {
  draft: boolean;
  /** Vor- und Nachname (Impressum, § 5 DDG). */
  name: string | null;
  /** Ladungsfähige Anschrift, kein Postfach. */
  address: string | null;
  email: string | null;
  /** Standort von Server und Datenbank (Render- und Supabase-Dashboard: Region). */
  region: string | null;
  /** Wie lange der Hoster Protokolle aufbewahrt, z. B. "7". */
  logDays: string | null;
}

export const OPERATOR: Operator = { draft: true, name: null, address: null, email: null, region: null, logDays: null };
