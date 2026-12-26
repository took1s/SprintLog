namespace SprintLog.Api.Models;

/// <summary>
/// Nachweis einer Einwilligung (DSGVO Art. 7 Abs. 1). Zeilen werden nie überschrieben: neue Textfassung = neue Zeile,
/// Widerruf = WithdrawnAt. Gelöscht wird nur zusammen mit dem Konto.
/// </summary>
public class UserConsent
{
    /// <summary>Speichern von Trainings- und Gesundheitsdaten (Voraussetzung für die App).</summary>
    public const string Health = "health";
    /// <summary>Weitergabe an Anthropic für den KI-Coach (freiwillig).</summary>
    public const string Ai = "ai";
    public static readonly string[] Kinds = { Health, Ai };

    public int Id { get; set; }
    public int UserId { get; set; }
    public string Kind { get; set; } = string.Empty;
    /// <summary>Fassung des Textes, dem zugestimmt wurde (frontend/src/legal/version.ts).</summary>
    public string Version { get; set; } = string.Empty;
    public DateTime GrantedAt { get; set; }
    public DateTime? WithdrawnAt { get; set; }
}
