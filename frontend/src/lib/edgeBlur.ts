// iOS 26 legt über den oberen Rand jeder App vom Home-Bildschirm einen eigenen Unschärfe-Verlauf (bis rund 40 px unter die
// Statusleiste). Abschalten kann eine Seite ihn nicht, solange das Bild bis unter die Uhr reicht (black-translucent), und eine
// andere Statusleiste gilt erst nach neuem Hinzufügen des Symbols - dabei löscht iOS die gespeicherten Daten der App.
// Darum rückt der Inhalt der Leisten darunter: html[data-edge-blur] setzt --edge in app.css.
export function hasEdgeBlur(nav: object, supports: (property: string, value: string) => boolean): boolean {
  // standalone gibt es nur bei Apple; Ankerpositionen kennt Safari erst ab 26 (die Versionsnummer fehlt in Apps vom Home-Bildschirm)
  return 'standalone' in nav && nav.standalone === true && supports('anchor-name', '--a');
}
export function initEdgeBlur(): void {
  if (hasEdgeBlur(navigator, (p, v) => CSS.supports(p, v))) document.documentElement.dataset.edgeBlur = '';
}
