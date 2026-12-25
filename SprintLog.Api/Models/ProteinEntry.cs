namespace SprintLog.Api.Models;

/// <summary>
/// Eine Eiweiß-Mahlzeit. Eigene Zeile mit Client-Id statt Tagessumme: Einträge von zwei Geräten ergänzen sich, statt sich
/// zu überschreiben. DailyLog.ProteinG bleibt der Teil ohne Einzeleinträge (ältere App); Tagessumme = ProteinG + Einträge.
/// </summary>
public class ProteinEntry
{
    /// <summary>Obergrenze je Tag (Schutz vor Endlosschleifen, im Alltag sind es 4-10).</summary>
    public const int MaxPerDay = 60;

    public int Id { get; set; }
    public int UserId { get; set; }
    public string ClientId { get; set; } = string.Empty;
    /// <summary>Tag des Nutzers (nicht UTC).</summary>
    public DateOnly Day { get; set; }
    public int Grams { get; set; }
    /// <summary>Schnellwahl der App ("quark", "shake" ...); null = eigene Gramm.</summary>
    public string? Food { get; set; }
    /// <summary>Uhrzeit des Nutzers "HH:mm"; null = nachgetragen.</summary>
    public string? Time { get; set; }
    public DateTime UpdatedAt { get; set; }
}
