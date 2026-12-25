namespace SprintLog.Api.Models;

/// <summary>
/// KI-Ausgaben aller Nutzer zusammen, eine Zeile pro Tag (UTC). Bewusst ohne Nutzer-Bezug: hier geht es nur um Geld.
/// </summary>
public class AiUsageDay
{
    public DateOnly Day { get; set; }

    /// <summary>Kosten in Millionstel US-Dollar (ganze Zahl, damit beim Addieren nichts verloren geht).</summary>
    public long CostMicroUsd { get; set; }

    /// <summary>Anzahl der Aufrufe der Claude-API.</summary>
    public int Calls { get; set; }
}
