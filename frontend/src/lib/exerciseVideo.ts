// Suche nach Technik-Videos auf YouTube. Nur ein Link: nichts wird eingebettet oder geladen, bevor der Nutzer tippt.

/** `name` und `hint` ("richtige Ausführung") in der Sprache der App, damit auch die Treffer in dieser Sprache kommen. */
export function videoSearchUrl(name: string, hint: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} ${hint}`.trim())}`;
}
