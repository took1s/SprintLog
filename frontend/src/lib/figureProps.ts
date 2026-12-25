// Zeichenhelfer und Geräte der Übungsfigur, die zu den Bewegungen aus figureExtra.ts gehören.

import { add, CX, GROUND, mid, W } from './figurePose';
import type { Pt, Skeleton } from './figurePose';

const G = GROUND;

export const f1 = (n: number) => Math.round(n * 10) / 10;
export const line = (a: Pt, b: Pt, cls: string) => `<line class="${cls}" x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}"/>`;
export const circle = (c: Pt, r: number, cls: string) => `<circle class="${cls}" cx="${f1(c[0])}" cy="${f1(c[1])}" r="${r}"/>`;
export const rect = (x: number, y: number, w: number, h: number, cls: string, rx = 3) => `<rect class="${cls}" x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${rx}"/>`;
const poly = (points: Pt[]) => `<polygon class="fx-gear" points="${points.map((p) => p.map(f1).join(',')).join(' ')}"/>`;
const bench = (x: number, w: number, h: number) => rect(x, G - h, w, 8, 'fx-gear') + rect(x + 8, G - h + 8, 6, h - 8, 'fx-gear', 1) + rect(x + w - 14, G - h + 8, 6, h - 8, 'fx-gear', 1);
const plate = (p: Pt, r = 10) => circle(p, r, 'fx-plate') + circle(p, 3, 'fx-hub');
const tower = (x: number, top = 10) => rect(x, top, 8, G - top, 'fx-gear', 1);
/** Polster parallel zum Rumpf: side = -1 am Rücken, +1 vor der Brust. */
function torsoPad(s: Skeleton, side: number, extra = 6): string {
  const [dx, dy] = [s.shoulder[0] - s.hip[0], s.shoulder[1] - s.hip[1]];
  const len = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / len, dy / len];
  const n: Pt = [-uy * side, ux * side];
  const from = add(s.hip, [n[0] * 8 - ux * extra, n[1] * 8 - uy * extra]);
  const to = add(s.shoulder, [n[0] * 8 + ux * extra, n[1] * 8 + uy * extra]);
  return line(from, to, 'fx-cable-thick');
}
/** Fortschritt 0..1 innerhalb eines Abschnitts der Phase. */
const part = (phase: number, from: number, to: number) => Math.max(0, Math.min(1, ((((phase % 1) + 1) % 1) - from) / (to - from)));

export const EXTRA_BACK_PROPS = ['smithRail', 'smithRailBack', 'parallettes', 'rackBarLow', 'cableBackLowN', 'hackPad', 'boxBehind', 'rackPins', 'hyperBench', 'cableBackLow', 'cableBackHigh', 'benchDecline', 'benchRow',
  'inclinePad', 'benchHigh', 'kneePad', 'backPad', 'preacherPad', 'cableLowFront', 'seatedDipFrame', 'chestPadLever', 'benchLeft', 'boxLeft', 'captainChair',
  'benchDip', 'ghdPad', 'hill', 'treadmill', 'treadmillIncline', 'elliptical', 'hurdles', 'cablesHigh', 'cablesLow', 'cablesMid', 'cableLowCross', 'cableAnkle', 'benchEnd', 'stairs',
  'frontRail', 'goal', 'benchProne', 'declineBench', 'landmineBase', 'resist', 'bandAbove', 'leverTop', 'torsoFrame'];

/** Geräte zu den Bewegungen aus figureExtra.ts. Unbekannte Namen zeichnen nichts. */
export function renderExtraProp(name: string, s: Skeleton, phase: number): string {
  const hm = mid(s.handN, s.handF);
  switch (name) {
    case 'barbellFront': return plate(add(s.shoulder, [7, 1]));
    case 'smithRail': return line([s.handN[0], 8], [s.handN[0], G], 'fx-gear-line');
    case 'parallettes': return [-9, 9].map((x) => line([s.handN[0] + x, s.handN[1] + 1], [s.handN[0] + x, G], 'fx-gear-line')).join('') + line([s.handN[0] - 14, s.handN[1] + 1], [s.handN[0] + 14, s.handN[1] + 1], 'fx-bar');
    case 'rackBarLow': return line([152, G - 60], [152, G], 'fx-gear-line') + circle([152, G - 60], 4, 'fx-hub');
    case 'floorLine': return line([CX, G - 3], [CX, G + 5], 'fx-bar');
    case 'smithRailBack': return line([s.shoulder[0] - 3, 8], [s.shoulder[0] - 3, G], 'fx-gear-line');
    case 'hackPad': return torsoPad(s, -1) + line([90, 10], [150, G - 4], 'fx-gear-line') + line([128, G - 1], [160, G - 12], 'fx-cable-thick');
    case 'boxBehind': return rect(62, G - 27, 36, 27, 'fx-gear', 2);
    case 'rackPins': return rect(CX + 18, G - 34, 6, 34, 'fx-gear', 1) + line([CX + 8, G - 34], [CX + 34, G - 34], 'fx-gear-line');
    // Frontansicht: Hantelstange quer mit Scheiben
    case 'barbellWide': return line([CX - 62, hm[1]], [CX + 62, hm[1]], 'fx-bar') + [-58, 52].map((x) => rect(CX + x, hm[1] - 14, 6, 28, 'fx-plate', 2)).join('');
    case 'hyperBench': return line(add(s.hip, [-8, 12]), add(s.hip, [14, -8]), 'fx-cable-thick') + line(add(s.hip, [4, 6]), [s.hip[0] + 4, G], 'fx-gear-line') + line([s.hip[0] + 4, G - 8], [56, G - 2], 'fx-gear-line') + rect(s.ankleN[0] - 10, s.ankleN[1] - 12, 10, 8, 'fx-gear');
    case 'cableBackLow': return tower(8) + line([16, G - 16], hm, 'fx-cable');
    case 'cableBackLowN': return tower(8) + line([16, G - 16], s.handN, 'fx-cable');
    case 'cableBackHigh': return tower(8) + line([16, 24], hm, 'fx-cable');
    case 'cableLowFront': return tower(W - 16) + line([W - 16, G - 10], hm, 'fx-cable');
    case 'declineBench': return poly([[54, G - 30], [58, G - 38], [150, G - 60], [150, G - 50]]) + rect(66, G - 30, 6, 30, 'fx-gear', 1) + rect(134, G - 48, 6, 48, 'fx-gear', 1) + circle(add(s.ankleN, [-2, -7]), 5, 'fx-gear');
    case 'benchDecline': return poly([[62, G - 22], [66, G - 30], [136, G - 46], [136, G - 36]]) + rect(74, G - 22, 6, 22, 'fx-gear', 1) + rect(122, G - 36, 6, 36, 'fx-gear', 1) + circle(add(s.ankleN, [4, -8]), 5, 'fx-gear');
    case 'benchRow': return bench(58, 112, 41);
    case 'inclinePad': return torsoPad(s, 1, 2) + line(add(mid(s.hip, s.shoulder), [6, 12]), [s.hip[0] + 34, G], 'fx-gear-line') + line([s.hip[0] + 14, G], [s.hip[0] + 54, G], 'fx-gear-line');
    case 'benchHigh': return bench(CX - 30, 92, 66);
    case 'benchProne': return bench(CX - 10, 92, 38);
    case 'dumbbellN': return rect(s.handN[0] - 6, s.handN[1] - 3.5, 12, 7, 'fx-db', 2);
    case 'tbar': return line([24, G - 3], hm, 'fx-bar') + circle([24, G - 4], 4, 'fx-hub') + plate(add(hm, [4, 1]), 9);
    case 'tbarN': return line([24, G - 3], s.handN, 'fx-bar') + circle([24, G - 4], 4, 'fx-hub') + plate(add(s.handN, [4, 1]), 9);
    case 'kneePad': return rect(s.kneeN[0] - 24, s.kneeN[1] + 5, 34, 6, 'fx-gear') + line([s.kneeN[0] - 22, s.kneeN[1] + 8], [s.kneeN[0] - 22, G], 'fx-gear-line');
    case 'plateHang': return line(s.hip, add(s.hip, [4, 22]), 'fx-cable') + plate(add(s.hip, [4, 28]), 8);
    case 'plateHands': return plate(add(hm, [3, 0]), 10);
    case 'leverTop': return line([s.hip[0] - 34, 12], [s.hip[0] - 34, G], 'fx-gear-line') + line([s.hip[0] - 34, 16], hm, 'fx-bar');
    case 'backPad': return torsoPad(s, -1) + line(add(mid(s.hip, s.shoulder), [-10, 8]), [s.hip[0] - 26, G], 'fx-gear-line');
    case 'preacherPad': return line(add(s.shoulder, [2, 12]), add(s.elbowN, [6, 8]), 'fx-cable-thick') + line(add(s.elbowN, [2, 10]), [s.elbowN[0] + 2, G], 'fx-gear-line');
    case 'seatedDipFrame': return line([s.hip[0] - 34, s.handN[1] + 1], [s.hip[0] + 14, s.handN[1] + 1], 'fx-bar') + line([s.hip[0] - 32, s.handN[1]], [s.hip[0] - 32, G], 'fx-gear-line');
    case 'chestPadLever': return rect(s.hip[0] + 11, s.hip[1] - 48, 7, 40, 'fx-gear') + line([W - 30, 40], [W - 30, G], 'fx-gear-line') + line([W - 30, 60], hm, 'fx-bar');
    case 'benchLeft': return bench(28, 46, 38);
    case 'boxLeft': return rect(16, G - 36, 44, 36, 'fx-gear', 2);
    case 'captainChair': return rect(s.shoulder[0] - 15, s.shoulder[1] - 6, 7, 56, 'fx-gear') + line([s.shoulder[0] - 12, s.shoulder[1]], [s.shoulder[0] - 12, G], 'fx-gear-line') + rect(s.elbowN[0] - 4, s.elbowN[1] + 4, 32, 6, 'fx-gear');
    case 'benchDip': return bench(34, 50, 42);
    case 'ghdPad': return rect(s.kneeN[0] - 4, s.kneeN[1] + 4, 26, 12, 'fx-gear', 5) + line([s.kneeN[0] + 9, s.kneeN[1] + 16], [s.kneeN[0] + 9, G], 'fx-gear-line') + rect(s.ankleN[0] - 6, s.ankleN[1] - 12, 14, 8, 'fx-gear') + line([s.ankleN[0], s.ankleN[1] + 6], [s.ankleN[0], G], 'fx-gear-line') + line([s.ankleN[0], G - 2], [s.kneeN[0] + 9, G - 2], 'fx-gear-line');
    case 'bandAbove': return line([26, 12], mid(s.shoulder, mid(s.shoulder, s.hip)), 'fx-cable-thick') + rect(18, 6, 16, 8, 'fx-gear');
    case 'hill': return poly([[8, G], [W - 8, G - 34], [W - 8, G]]);
    case 'resist': return line(s.hip, [30, G - 12], 'fx-cable') + rect(12, G - 14, 26, 12, 'fx-gear', 2) + rect(18, G - 26, 14, 12, 'fx-plate', 2);
    case 'treadmill': return rect(CX - 56, G - 6, 112, 6, 'fx-gear', 2) + line([CX + 52, G - 6], [CX + 62, G - 82], 'fx-gear-line') + line([CX + 62, G - 82], [CX + 46, G - 84], 'fx-gear-line');
    case 'treadmillIncline': return poly([[CX - 60, G], [CX + 56, G - 22], [CX + 56, G - 14], [CX - 48, G]]) + line([CX + 54, G - 18], [CX + 64, G - 100], 'fx-gear-line') + line([CX + 64, G - 100], [CX + 48, G - 102], 'fx-gear-line') + line([CX + 54, G - 14], [CX + 54, G], 'fx-gear-line');
    case 'elliptical': return line([s.ankleN[0] - 12, s.ankleN[1] + 5], [s.ankleN[0] + 16, s.ankleN[1] + 5], 'fx-bar') + line([s.ankleF[0] - 12, s.ankleF[1] + 5], [s.ankleF[0] + 16, s.ankleF[1] + 5], 'fx-gear-line')
      + line(s.handN, [CX + 44, G - 30], 'fx-gear-line') + line(s.handF, [CX + 44, G - 30], 'fx-gear-line') + circle([CX + 44, G - 26], 16, 'fx-wheel') + line([CX - 46, G - 1], [CX + 64, G - 1], 'fx-gear-line');
    case 'hurdles': return [76, 146].map((x) => line([x, G], [x, G - 18], 'fx-gear-line') + line([x - 6, G - 18], [x + 6, G - 18], 'fx-bar')).join('');
    // Kabeltürme in der Frontansicht
    case 'cablesHigh': return tower(8) + tower(W - 16) + line([16, 24], s.handF, 'fx-cable') + line([W - 16, 24], s.handN, 'fx-cable');
    case 'cablesLow': return tower(8) + tower(W - 16) + line([16, G - 12], s.handF, 'fx-cable') + line([W - 16, G - 12], s.handN, 'fx-cable');
    case 'cablesMid': return tower(8) + tower(W - 16) + line([W - 16, 66], s.handF, 'fx-cable') + line([16, 66], s.handN, 'fx-cable');
    case 'cableLowCross': return tower(8) + line([16, G - 12], s.handN, 'fx-cable');
    case 'cableAnkle': return tower(8) + line([16, G - 8], s.ankleN, 'fx-cable');
    case 'benchEnd': return rect(CX - 15, s.hip[1] + 3, 30, 7, 'fx-gear') + rect(CX - 3, s.hip[1] + 10, 6, G - s.hip[1] - 10, 'fx-gear', 1);
    case 'stairs': return [0, 1, 2].map((i) => rect(CX + 2 + i * 22, G - 14 - i * 16, 22, 14 + i * 16, 'fx-gear', 0)).join('') + line([CX + 60, G - 40], [CX + 60, G - 100], 'fx-gear-line');
    case 'frontRail': return line([s.handN[0], s.handN[1]], [s.handN[0], G], 'fx-gear-line');
    case 'kneeWeight': return plate(add(s.kneeN, [-6, -12]), 8);
    case 'shoulderPads': return rect(s.shoulder[0] - 8, s.shoulder[1] - 9, 18, 7, 'fx-gear') + line([s.shoulder[0] + 10, s.shoulder[1] - 6], [W - 34, s.shoulder[1] - 6], 'fx-bar') + tower(W - 38, 20);
    case 'padHip': return rect(s.hip[0] - 10, s.hip[1] - 13, 20, 8, 'fx-gear') + line([s.hip[0] + 10, s.hip[1] - 10], [W - 14, G - 20], 'fx-gear-line');
    case 'landmineBase': return line([CX, G - 3], hm, 'fx-bar') + circle([CX, G - 4], 4, 'fx-hub');
    case 'rollerWeight': { const y = hm[1] + 26 + 34 * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)); return line(hm, [hm[0], y], 'fx-cable') + plate([hm[0], y + 6], 7) + rect(hm[0] - 5, hm[1] - 4, 10, 8, 'fx-db', 2); }
    case 'torsoFrame': return line([hm[0] - 14, s.shoulder[1] + 22], [hm[0] + 14, s.shoulder[1] + 22], 'fx-bar');
    // Ball
    case 'ballPass': { // rollt nach dem Kontakt nach rechts weg und kommt zurück
      const out = part(phase, 0.38, 0.62);
      const back = part(phase, 0.72, 0.98);
      return circle([CX + 18 + 100 * (out - back), G - 7], 7, 'fx-ball');
    }
    case 'ballShot': { const p = part(phase, 0.38, 0.6); const gone = phase % 1 > 0.7 ? 0 : 1; return circle(gone ? [CX + 18 + 74 * p, G - 7 - 60 * p] : [CX + 18, G - 7], 7, 'fx-ball'); }
    case 'goal': return line([W - 14, G], [W - 14, G - 92], 'fx-bar') + [0, 1, 2, 3].map((i) => line([W - 14, G - 92 + i * 26], [W - 2, G - 80 + i * 22], 'fx-cable')).join('');
    case 'ballDribble': return circle([CX + 34 + 9 * Math.sin(4 * Math.PI * phase), G - 7], 7, 'fx-ball');
    case 'ballThrow': { // fliegt aus der Streckung an die Wand und zurück in die Hände
      const p = part(phase, 0.67, 0.98);
      if (!p) return circle(add(hm, [0, -4]), 8, 'fx-ball');
      const h = add(hm, [0, -4]);
      const k = Math.sin(Math.PI * p);
      return circle([h[0] + (W - 24 - h[0]) * k, h[1] + (24 - h[1]) * k * 0.8], 8, 'fx-ball');
    }
    case 'ballSide': { const p = part(phase, 0.5, 0.95); const k = Math.sin(Math.PI * p); return circle([hm[0] + (W - 14 - hm[0]) * k, hm[1]], 8, 'fx-ball'); }
    default: return '';
  }
}
