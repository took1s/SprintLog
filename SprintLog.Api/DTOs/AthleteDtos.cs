using SprintLog.Api.Infrastructure;
using SprintLog.Api.Models;

namespace SprintLog.Api.DTOs;

public record FitnessTestInput(DateOnly Day, string? Test, double Value, string? Notes = null)
{
    public ValidationErrors Validate(DateOnly today) => new ValidationErrors()
        .AddIf(Test is null || !FitnessTest.Ranges.ContainsKey(Test), "test", "Unknown test.")
        .AddIf(Test is not null && FitnessTest.Ranges.TryGetValue(Test, out var r) && (Value < r.Min || Value > r.Max || double.IsNaN(Value)), "value", "Value is out of range for this test.")
        .AddIf(Day > today.AddDays(1) || Day < today.AddYears(-10), "day", "Day is out of range.")
        .AddIf(Notes is { Length: > 200 }, "notes", "Notes must not exceed 200 characters.");
}

public record FitnessTestResponse(string ClientId, DateOnly Day, string Test, double Value, string? Notes, DateTime UpdatedAt)
{
    public static FitnessTestResponse From(FitnessTest t) => new(t.ClientId, t.Day, t.Test, t.Value, t.Notes, t.UpdatedAt);
}

/// <summary>
/// Changed nennt die auf diesem Gerät geänderten Felder (Namen wie im JSON); nur sie ersetzen Gespeichertes, damit ein zweites
/// Gerät mit altem Stand nichts löscht. Ohne Changed (ältere App) gilt der ganze Tag.
/// </summary>
public record DailyLogInput(double? WeightKg = null, int? ProteinG = null, int? SleepMinutes = null, int? RestingHr = null, int? Hrv = null, int? Steps = null,
    List<string>? Changed = null)
{
    private bool Has(string field) => Changed is null || Changed.Contains(field);

    public void ApplyTo(DailyLog log)
    {
        if (Has("weightKg")) log.WeightKg = WeightKg is { } w ? Math.Round(w, 1) : null;
        if (Has("proteinG")) log.ProteinG = ProteinG;
        if (Has("sleepMinutes")) log.SleepMinutes = SleepMinutes;
        if (Has("restingHr")) log.RestingHr = RestingHr;
        if (Has("hrv")) log.Hrv = Hrv;
        if (Has("steps")) log.Steps = Steps;
    }

    public ValidationErrors Validate() => new ValidationErrors()
        .AddIf(WeightKg is < 30 or > 250, "weightKg", "Weight must be between 30 and 250 kg.")
        .AddIf(ProteinG is < 0 or > 600, "proteinG", "Protein must be between 0 and 600 g.")
        .AddIf(SleepMinutes is < 0 or > 1440, "sleepMinutes", "Sleep must be between 0 and 24 h.")
        .AddIf(RestingHr is < 25 or > 150, "restingHr", "Resting heart rate must be between 25 and 150.")
        .AddIf(Hrv is < 1 or > 400, "hrv", "HRV must be between 1 and 400 ms.")
        .AddIf(Steps is < 0 or > 150_000, "steps", "Steps are out of range.");
}

public record DailyLogResponse(DateOnly Day, double? WeightKg, int? ProteinG, int? SleepMinutes, int? RestingHr, int? Hrv, int? Steps, DateTime UpdatedAt)
{
    public static DailyLogResponse From(DailyLog d) => new(d.Day, d.WeightKg, d.ProteinG, d.SleepMinutes, d.RestingHr, d.Hrv, d.Steps, d.UpdatedAt);
}

public record ProteinEntryInput(DateOnly Day, int Grams, string? Food = null, string? Time = null)
{
    public ValidationErrors Validate(DateOnly today) => new ValidationErrors()
        .AddIf(Day > today.AddDays(1) || Day < today.AddYears(-5), "day", "Day is out of range.")
        .AddIf(Grams is < 1 or > 600, "grams", "Protein must be between 1 and 600 g.")
        .AddIf(Food is not null && (Food.Length is 0 or > 16 || !Food.All(char.IsAsciiLetterOrDigit)), "food", "Unknown food.")
        .AddIf(Time is not null && !TimeOnly.TryParseExact(Time, "HH:mm", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out _), "time", "Time must be HH:mm.");
}

public record ProteinEntryResponse(string ClientId, DateOnly Day, int Grams, string? Food, string? Time, DateTime UpdatedAt)
{
    public static ProteinEntryResponse From(ProteinEntry p) => new(p.ClientId, p.Day, p.Grams, p.Food, p.Time, p.UpdatedAt);
}
