using System.Net;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using SprintLog.Api.Data;
using SprintLog.Api.Endpoints;
using SprintLog.Api.Services;

namespace SprintLog.Api.Tests;

/// <summary>
/// Werkzeug-Schleife gegen die Regeln der echten API (ohne Datenbank): Sonnet 5.5 lehnt erzwungene Werkzeuge mit 400 ab
/// (https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools#forcing-tool-use), Antworten können am
/// Token-Limit abgeschnitten sein, und das Modell kann ablehnen (stop_reason "refusal").
/// </summary>
public class AiRunLoopTests
{
    private const string Sonnet = "claude-sonnet-5-5";

    private static AiTools Tools()
    {
        // Wird nie geöffnet: die Tests rufen nur Werkzeuge auf, die ohne Datenbank antworten
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=unused").Options);
        return new AiTools(db, TimeProvider.System, new CoachMemoryService(db, TimeProvider.System));
    }

    private static Task<AiEndpoints.RunResult> RunAsync(FakeAiClient ai, string? finalTool, int maxSteps = 3) =>
        AiEndpoints.RunAsync(ai, Tools(), 1, Sonnet, "system", new JsonArray(new JsonObject { ["role"] = "user", ["content"] = "Hi" }),
            [AiTools.SubmitReportTool], 1000, maxSteps, finalTool, NullLoggerFactory.Instance, CancellationToken.None);

    private static AiResponse Lookup() => AiResponse.FromTool("unknown_lookup", new { });
    private static AiResponse Report(string headline, string stop = "tool_use") => AiResponse.FromTool(AiTools.SubmitReport, new { headline }) with { StopReason = stop };

    [Fact]
    public async Task Last_step_asks_for_the_final_tool_without_forcing_it()
    {
        var ai = new FakeAiClient { Reply = (_, n) => n < 2 ? Lookup() : Report("Fertig") };
        var run = await RunAsync(ai, AiTools.SubmitReport);
        Assert.Equal("Fertig", run.Final!.Value.GetProperty("headline").GetString());
        Assert.All(ai.Requests, r => Assert.Null(r.ToolChoice));
        Assert.Contains(AiTools.SubmitReport, (string?)ai.Requests[^1].Messages[^1]!["content"]);
        // Fehlgeschlagenes Werkzeug ist als Fehler markiert
        Assert.True((bool?)ai.Requests[1].Messages[^1]!["content"]![0]!["is_error"]);
    }

    [Fact]
    public async Task Text_instead_of_the_final_tool_is_asked_again_but_not_forever()
    {
        var ai = new FakeAiClient { Reply = (_, n) => n == 0 ? AiResponse.FromText("Hier ist der Bericht ...") : Report("Fertig") };
        Assert.NotNull((await RunAsync(ai, AiTools.SubmitReport)).Final);
        Assert.Equal(2, ai.Requests.Count);

        ai.Reset((_, _) => AiResponse.FromText("Ich mag nicht."));
        Assert.Null((await RunAsync(ai, AiTools.SubmitReport)).Final);
        Assert.Equal(3, ai.Requests.Count); // Antwort + zwei Bitten
    }

    [Fact]
    public async Task Tool_call_cut_off_at_the_token_limit_is_not_used()
    {
        var ai = new FakeAiClient { Reply = (_, n) => n == 0 ? Report("Abgeschn", "max_tokens") : Report("Vollständig") };
        var run = await RunAsync(ai, AiTools.SubmitReport);
        Assert.Equal("Vollständig", run.Final!.Value.GetProperty("headline").GetString());
        var result = ai.Requests[1].Messages[^1]!["content"]![0]!;
        Assert.Equal("tool_result", (string?)result["type"]);
        Assert.True((bool?)result["is_error"]);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(AiTools.SubmitReport)]
    public async Task Refusal_is_reported_as_such(string? finalTool)
    {
        var ai = new FakeAiClient { Reply = (_, _) => AiResponse.FromText("Angefangen", "refusal") };
        var e = await Assert.ThrowsAsync<AiException>(() => RunAsync(ai, finalTool));
        Assert.Equal("ai_refused", e.Code);
        Assert.Single(ai.Requests); // dieselbe Anfrage noch einmal würde wieder abgelehnt
    }
}
