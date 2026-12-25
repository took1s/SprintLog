using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using SprintLog.Api.Data;
using SprintLog.Api.Infrastructure;

namespace SprintLog.Api.Services;

/// <summary>Preise der Claude-Modelle in US-Dollar pro Million Tokens (= Millionstel Dollar pro Token).</summary>
public static class AiPrices
{
    public sealed record Price(decimal Input, decimal CacheWrite, decimal CacheRead, decimal Output);

    /// <summary>Unbekanntes Modell (z. B. per Ai:Model gesetzt): lieber zu teuer rechnen als das Limit zu verfehlen.</summary>
    private static readonly Price Unknown = new(10m, 12.5m, 1m, 50m);

    // Stand 25.12.2026: https://platform.claude.com/docs/en/about-claude/pricing (Cache-Schreiben: 5 Minuten)
    private static readonly Dictionary<string, Price> Known = new()
    {
        ["claude-haiku-5-5"] = new(0.10m, 0.125m, 0.01m, 0.50m),
        ["claude-haiku-4-5"] = new(1m, 1.25m, 0.10m, 5m),
        ["claude-sonnet-5-6"] = new(2m, 2.5m, 0.10m, 10m),
        ["claude-sonnet-5-5"] = new(2m, 2.5m, 0.10m, 10m),
        ["claude-opus-5-6"] = new(4m, 5m, 0.20m, 20m),
        ["claude-opus-5-5"] = new(4m, 5m, 0.20m, 20m),
    };

    /// <summary>Haiku 5.5 kostet bei Anfragen über 100 000 Tokens das Fünffache.</summary>
    private const int HaikuLongPrompt = 100_000;

    public static long MicroUsd(string model, int input, int cacheWrite, int cacheRead, int output)
    {
        // Auch datierte Namen erkennen (claude-haiku-4-5-20251001)
        var name = Known.Keys.FirstOrDefault(k => model == k || model.StartsWith(k + "-", StringComparison.Ordinal));
        var p = name is null ? Unknown : Known[name];
        var factor = name == "claude-haiku-5-5" && (long)input + cacheWrite + cacheRead > HaikuLongPrompt ? 5m : 1m;
        return (long)Math.Ceiling(factor * (input * p.Input + cacheWrite * p.CacheWrite + cacheRead * p.CacheRead + output * p.Output));
    }
}

/// <summary>
/// Gemeinsame Obergrenze der KI-Kosten für ALLE Nutzer zusammen, pro Tag und pro Monat (UTC). <see cref="AiQuota"/> begrenzt
/// nur ein einzelnes Konto - viele neue Konten könnten sonst trotzdem eine hohe Rechnung verursachen.
/// Die Summe liegt in der Datenbank und übersteht Neustarts. Vor jeder Anfrage wird ein geschätzter Betrag reserviert, damit
/// gleichzeitige Anfragen das Limit nicht gemeinsam überspringen. Eine laufende Antwort wird nicht abgebrochen, daher ist eine
/// kleine Überschreitung (höchstens die laufenden Anfragen) möglich.
/// </summary>
public sealed class AiBudget(IServiceScopeFactory scopes, IOptions<AiOptions> options, TimeProvider time, ILogger<AiBudget> log)
{
    /// <summary>Reservierung pro Kontingent-Einheit (schnelle Frage 1, gründliche 4, Plan/Analyse 6): 2 Cent.</summary>
    public const long MicroUsdPerUnit = 20_000;

    private readonly SemaphoreSlim _gate = new(1, 1);
    private long _reserved;
    private long _unsaved;
    private DateOnly _reportedOn;

    private DateOnly Today => DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);

    private static long Micro(decimal usd) => (long)(Math.Max(0m, usd) * 1_000_000m);

    /// <summary>Reserviert Geld für eine Anfrage; null = Tages- oder Monatsbudget erreicht.</summary>
    public async Task<IDisposable?> TryReserveAsync(int units, CancellationToken ct)
    {
        var amount = units * MicroUsdPerUnit;
        await _gate.WaitAsync(ct);
        try
        {
            var (day, month) = await SpentAsync(ct);
            var pending = _reserved + _unsaved + amount;
            if (day + pending > Micro(options.Value.DailyBudgetUsd) || month + pending > Micro(options.Value.MonthlyBudgetUsd))
            {
                if (_reportedOn != Today)
                {
                    _reportedOn = Today;
                    // Fehler-Stufe mit Absicht: so meldet Sentry es einmal am Tag
                    log.LogError("AI budget reached: {Day} of {DayLimit} USD today, {Month} of {MonthLimit} USD this month",
                        day / 1e6, options.Value.DailyBudgetUsd, month / 1e6, options.Value.MonthlyBudgetUsd);
                }
                return null;
            }
            _reserved += amount;
            return new Reservation(this, amount);
        }
        finally { _gate.Release(); }
    }

    /// <summary>Ausgaben heute und in diesem Monat in Millionstel Dollar.</summary>
    public async Task<(long Day, long Month)> SpentAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var today = Today;
        var first = new DateOnly(today.Year, today.Month, 1);
        var days = await db.AiUsageDays.AsNoTracking().Where(d => d.Day >= first && d.Day <= today).ToListAsync(ct);
        return (days.Where(d => d.Day == today).Sum(d => d.CostMicroUsd), days.Sum(d => d.CostMicroUsd));
    }

    /// <summary>Bucht echte Kosten. Unabhängig vom Abbruch der Anfrage - bezahlt ist bezahlt.</summary>
    public async Task RecordAsync(long microUsd)
    {
        await _gate.WaitAsync();
        try
        {
            var amount = microUsd + _unsaved;
            _unsaved = amount;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var day = Today;
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "AiUsageDays" ("Day", "CostMicroUsd", "Calls") VALUES ({day}, {amount}, 1)
                ON CONFLICT ("Day") DO UPDATE SET "CostMicroUsd" = "AiUsageDays"."CostMicroUsd" + EXCLUDED."CostMicroUsd", "Calls" = "AiUsageDays"."Calls" + 1
                """);
            _unsaved = 0;
        }
        catch (Exception e)
        {
            // Die Antwort ist schon da und soll ankommen; der Betrag bleibt gemerkt und wird mit dem nächsten Aufruf gebucht
            log.LogError(e, "Saving the AI cost failed");
        }
        finally { _gate.Release(); }
    }

    /// <summary>Client, der jeden Aufruf bucht.</summary>
    public IAiClient Meter(IAiClient inner) => new MeteredAiClient(inner, this, time);

    private sealed class Reservation(AiBudget budget, long amount) : IDisposable
    {
        private int _done;
        public void Dispose()
        {
            if (Interlocked.Exchange(ref _done, 1) != 0) return;
            budget._gate.Wait();
            try { budget._reserved -= amount; }
            finally { budget._gate.Release(); }
        }
    }

    private sealed class MeteredAiClient(IAiClient inner, AiBudget budget, TimeProvider time) : IAiClient
    {
        /// <summary>Ab dieser Dauer hat das Modell wahrscheinlich gearbeitet - ein Verbindungsfehler kommt schneller.</summary>
        private static readonly TimeSpan LikelyBilled = TimeSpan.FromSeconds(5);

        public bool IsEnabled => inner.IsEnabled;

        public async Task<AiResponse> CompleteAsync(AiRequest r, CancellationToken ct)
        {
            var started = time.GetTimestamp();
            AiResponse response;
            try { response = await inner.CompleteAsync(r, ct); }
            catch (Exception e) when (e is OperationCanceledException or AiException { Code: "ai_unavailable", Status: HttpStatusCode.ServiceUnavailable })
            {
                // Zeitüberschreitung: Anthropic kann trotzdem abrechnen, der Verbrauch ist aber unbekannt -> vorsichtig schätzen
                if (time.GetElapsedTime(started) >= LikelyBilled) await budget.RecordAsync(Estimate(r));
                throw;
            }
            await budget.RecordAsync(AiPrices.MicroUsd(r.Model, response.InputTokens, response.CacheWriteTokens, response.CacheReadTokens, response.OutputTokens));
            return response;
        }

        private static long Estimate(AiRequest r)
        {
            var chars = r.System.Length + r.Messages.ToJsonString().Length + (r.Tools?.Sum(t => t.Description.Length + t.InputSchema.ToJsonString().Length) ?? 0);
            return AiPrices.MicroUsd(r.Model, 0, chars / 3, 0, r.MaxTokens);
        }
    }
}
