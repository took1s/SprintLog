// Welche Übung ist als Nächstes dran? Rein rechnerisch, ohne UI (für die Karte, die sich Anfängern von selbst öffnet).

export interface GuideBlock { id: number; sets: number; done: boolean }

/** Übung direkt vor ihrem ersten Satz, sonst null. `focus` = gerade hinzugefügt und deshalb dran, auch wenn davor noch etwas offen steht. */
export function currentBlock(blocks: readonly GuideBlock[], focus: number | null): number | null {
  const open = blocks.filter((b) => !b.done);
  const next = open.find((b) => b.id === focus && !b.sets) ?? open[0];
  return next && !next.sets ? next.id : null;
}

/** Erste neu hinzugefügte Übung, wenn alle bisherigen schon Sätze haben oder fertig sind. */
export function freshlyAdded(now: readonly GuideBlock[], before: readonly GuideBlock[]): number | null {
  const old = new Set(before.map((b) => b.id));
  const added = now.find((b) => !old.has(b.id));
  if (!added || now.some((b) => old.has(b.id) && !b.done && !b.sets)) return null;
  return added.id;
}
