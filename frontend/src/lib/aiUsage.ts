/** Das Tageskontingent beginnt auf dem Server um Mitternacht UTC neu (AiQuota.cs) - angezeigt wird die Ortszeit. */
export function nextQuotaReset(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}
