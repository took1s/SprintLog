// Eigene Plugins der nativen App (Swift/Kotlin) nachladen.

/**
 * Lädt ein eigenes Plugin beim ersten Aufruf. Bewusst in { plugin } verpackt: Capacitor-Plugins sind Proxys, die auf
 * JEDEN Namen mit einer Funktion antworten - auch auf "then". Ein Promise, das direkt mit dem Proxy aufgelöst wird,
 * hält ihn für ein weiteres Promise, wartet auf ihn und wird nie fertig (kein Fehler, der Aufruf hängt einfach).
 */
export function lazyPlugin<T>(name: string): () => Promise<{ plugin: T }> {
  let loaded: Promise<{ plugin: T }> | null = null;
  return () => (loaded ??= import('@capacitor/core').then((m) => ({ plugin: m.registerPlugin<T>(name) })));
}
