// «Problem melden»: fertige E-Mail mit den technischen Angaben, die man zum Nachstellen braucht.
// Es geht nichts von selbst hinaus: der Text steht offen in der Mail und lässt sich vor dem Senden löschen.
export const REPORT_EMAIL = 'sprintlog.client@gmail.com';

export interface ReportInfo { subject: string; questions: string; details: readonly string[] }

export function reportLink({ subject, questions, details }: ReportInfo): string {
  // encodeURIComponent statt URLSearchParams: Mail-Programme zeigen "+" sonst als Pluszeichen; Zeilenumbruch ist CRLF (RFC 6068)
  const body = `${questions}\n\n---\n${details.join('\n')}`.replace(/\n/g, '\r\n');
  return `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Welche Fassung läuft: der Hash im Namen des Hauptskripts ("index-Ab12Cd34"). */
export function buildName(): string {
  const src = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '';
  return src.split('/').pop()?.replace(/\.\w+$/, '') || '?';
}
