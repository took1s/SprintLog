using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SprintLog.Api.Data;
using SprintLog.Api.Infrastructure;
using SprintLog.Api.Services;

namespace SprintLog.Api.Tests;

/// <summary>Gemeinsames KI-Budget aller Nutzer: Preise, Tag, Monat, Neustart, gleichzeitige Anfragen, Fehler.</summary>
[Collection(ApiCollection.Name)]
public class AiBudgetTests : IAsyncLifetime
{
    private readonly SprintLogApiFactory _factory;

    public AiBudgetTests(SprintLogApiFactory factory)
    {
        _factory = factory;
        _factory.Ai.Reset();
    }

    public Task InitializeAsync() => ClearAsync();
    public Task DisposeAsync() => ClearAsync(); // andere Tests teilen sich die Datenbank

    private async Task ClearAsync()
    {
        using var scope = _factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AppDbContext>().AiUsageDays.ExecuteDeleteAsync();
    }

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
        public override long GetTimestamp() => Now.Ticks;
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;
    }

    private AiBudget Budget(TimeProvider time, decimal day = 1m, decimal month = 1.5m) => new(
        _factory.Services.GetRequiredService<IServiceScopeFactory>(),
        Options.Create(new AiOptions { DailyBudgetUsd = day, MonthlyBudgetUsd = month }), time, NullLogger<AiBudget>.Instance);

    private static readonly DateTimeOffset MidMonth = new(2027, 3, 15, 12, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("claude-haiku-5-5", 1_000, 2_000, 10_000, 500, 700)]          // 100 + 250 + 100 + 250
    [InlineData("claude-haiku-5-5", 0, 0, 100_001, 0, 5_001)]                 // langer Prompt: fünffach, aufgerundet
    [InlineData("claude-sonnet-5-5", 1_000, 2_000, 10_000, 500, 13_000)]      // 2000 + 5000 + 1000 + 5000
    [InlineData("claude-haiku-4-5-20251001", 1_000, 0, 0, 0, 1_000)]          // datierter Name
    [InlineData("something-new", 1_000, 0, 0, 0, 10_000)]                     // unbekannt: teuerster Preis
    public void Prices_match_the_official_list(string model, int input, int write, int read, int output, long expected) =>
        Assert.Equal(expected, AiPrices.MicroUsd(model, input, write, read, output));

    [Fact]
    public async Task Daily_limit_blocks_until_the_next_day_and_survives_a_restart()
    {
        var time = new FixedTime(MidMonth);
        await Budget(time).RecordAsync(990_000); // 0,99 von 1 Dollar

        var restarted = Budget(time); // neue Instanz = Neustart des Servers
        Assert.Null(await restarted.TryReserveAsync(1, default));

        time.Now = MidMonth.AddDays(1);
        Assert.NotNull(await restarted.TryReserveAsync(1, default));
    }

    [Fact]
    public async Task Monthly_limit_blocks_on_a_fresh_day_and_resets_with_the_month()
    {
        var time = new FixedTime(MidMonth);
        var budget = Budget(time);
        await budget.RecordAsync(800_000);
        time.Now = MidMonth.AddDays(1);
        await budget.RecordAsync(700_000);

        time.Now = MidMonth.AddDays(2); // heute noch nichts ausgegeben, aber der Monat ist voll
        Assert.Null(await budget.TryReserveAsync(1, default));

        time.Now = new DateTimeOffset(2027, 4, 1, 0, 0, 1, TimeSpan.Zero);
        Assert.NotNull(await budget.TryReserveAsync(1, default));
    }

    [Fact]
    public async Task Parallel_requests_cannot_pass_the_limit_together_and_a_finished_one_frees_its_reservation()
    {
        var budget = Budget(new FixedTime(MidMonth), day: 0.05m); // Platz für zwei schnelle Fragen (je 2 Cent)
        var results = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => budget.TryReserveAsync(1, default)));
        Assert.Equal(2, results.Count(r => r is not null));

        var first = results.First(r => r is not null)!;
        first.Dispose();
        first.Dispose(); // doppelt freigeben darf nicht doppelt zählen
        Assert.NotNull(await budget.TryReserveAsync(1, default));
        Assert.Null(await budget.TryReserveAsync(1, default));
    }

    [Fact]
    public async Task Parallel_records_add_up()
    {
        var budget = Budget(new FixedTime(MidMonth));
        await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => budget.RecordAsync(1_000)));
        Assert.Equal((20_000, 20_000), await budget.SpentAsync(default));
    }

    private sealed class SlowTimeout(FixedTime time, TimeSpan after) : IAiClient
    {
        public bool IsEnabled => true;
        public Task<AiResponse> CompleteAsync(AiRequest request, CancellationToken ct)
        {
            time.Now += after;
            throw new AiException("ai_unavailable", HttpStatusCode.ServiceUnavailable);
        }
    }

    [Theory]
    [InlineData(180, true)]  // Zeitüberschreitung: könnte abgerechnet werden
    [InlineData(0, false)]   // keine Verbindung: kostet nichts
    public async Task Timeouts_are_booked_as_an_estimate(int seconds, bool booked)
    {
        var time = new FixedTime(MidMonth);
        var budget = Budget(time);
        var client = budget.Meter(new SlowTimeout(time, TimeSpan.FromSeconds(seconds)));
        await Assert.ThrowsAsync<AiException>(() => client.CompleteAsync(new AiRequest("claude-sonnet-5-5", "system", new(), 1000), default));
        Assert.Equal(booked, (await budget.SpentAsync(default)).Day > 0);
    }

    [Fact]
    public async Task Api_books_every_model_call_and_stops_all_users_when_the_budget_is_used_up()
    {
        var first = await _factory.CreateUserAsync();
        // 1 Million Ausgabe-Tokens Haiku = 0,50 Dollar
        _factory.Ai.Reply = (_, _) => AiResponse.FromText("ok") with { OutputTokens = 1_000_000 };
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await first.Client.PostAsJsonAsync("/api/ai/ask", new { question = "Frage eins" }));

        var budget = _factory.Services.GetRequiredService<AiBudget>();
        Assert.Equal(500_000, (await budget.SpentAsync(default)).Day);

        await budget.RecordAsync(2_000_000);
        var calls = _factory.Ai.Requests.Count;
        var second = await _factory.CreateUserAsync(); // anderes, frisches Konto
        var res = await second.Client.PostAsJsonAsync("/api/ai/ask", new { question = "Frage zwei" });
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Equal("ai_budget", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(calls, _factory.Ai.Requests.Count); // kein bezahlter Aufruf mehr
        // Das eigene Tageskontingent bleibt unberührt
        Assert.Equal(12, (await second.Client.GetFromJsonAsync<JsonElement>("/api/ai/status")).GetProperty("remaining").GetInt32());
    }
}
