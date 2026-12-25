using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using SprintLog.Api.DTOs;
using SprintLog.Api.Endpoints;
using SprintLog.Api.Services;

namespace SprintLog.Api.Tests;

/// <summary>Prompts und Anfrage-Aufbau gegen die Empfehlungen der Claude-Doku (ohne Datenbank, ohne echte Anfragen).</summary>
public class AiPromptTests
{
    private static readonly PlanningPrompt Planning = new("(routines)", "(calendar)", "(performance)");

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static List<SystemPrompt> All(string? sport, int day = 25, string data = "snapshot")
    {
        var profile = new AthleteProfileDto(Goals: data, Sport: sport);
        var time = new Clock(new DateTimeOffset(2026, 12, day, 12, 0, 0, TimeSpan.Zero));
        return
        [
            AiEndpoints.CoachSystem(profile, data, Planning, data, "ru", false, time),
            AiEndpoints.CoachSystem(profile, data, Planning, data, "ru", true, time),
            AiEndpoints.PlanSystem(profile, data, Planning, data, "1 | Squat", "ru", time),
            AiEndpoints.AnalysisSystem(profile, data, Planning, data, "ru", time),
        ];
    }

    [Theory]
    [InlineData("football")]
    [InlineData("gym")]
    public void Prompts_name_only_tools_that_exist(string sport)
    {
        var known = AiTools.LiveWorkoutTools.Append(AiTools.SubmitReportTool).Select(t => t.Name).ToHashSet();
        var named = All(sport).Append<SystemPrompt>(AiEndpoints.LiveWorkoutBlock("{}"))
            .SelectMany(p => Regex.Matches(p.Text, @"\b(get|search|propose|submit|create|forget)_[a-z_]+\b").Select(m => m.Value)).ToHashSet();
        Assert.NotEmpty(named);
        Assert.Empty(named.Except(known));
    }

    [Fact]
    public void Rules_stay_the_same_over_days_and_athletes()
    {
        var today = All("gym");
        var tomorrow = All("gym", day: 26, data: "someone else");
        Assert.All(today.Zip(tomorrow), p => Assert.Equal(p.First.Rules, p.Second.Rules));
        Assert.All(today, p => Assert.Contains("2026-12-25 (Friday)", p.Data));
        Assert.All(today, p => Assert.Equal(p.Rules + p.Data, p.Text));
    }

    [Theory]
    [InlineData("gym", false)]
    [InlineData("home", false)]
    [InlineData("football", true)]
    [InlineData(null, true)]
    public void Football_rules_go_only_to_footballers(string? sport, bool football) =>
        Assert.All(All(sport), p => Assert.Equal(football, Regex.IsMatch(p.Rules, @"MD-\d|Nordic|get_match_stats|Team training")));

    [Fact]
    public void Request_caches_rules_data_and_the_growing_conversation()
    {
        var body = AnthropicAiClient.Body(new AiRequest("m", "RULESDATA", new JsonArray(new JsonObject { ["role"] = "user", ["content"] = "Hi" }), 100) { RulesLength = 5 });
        var system = body["system"]!.AsArray();
        Assert.Equal(new[] { "RULES", "DATA" }, system.Select(b => (string?)b!["text"]));
        Assert.All(system, b => Assert.Equal("ephemeral", (string?)b!["cache_control"]!["type"]));
        Assert.Equal("ephemeral", (string?)body["cache_control"]!["type"]);

        // Ohne Trennung (Übersetzung): ein Block, nie ein leerer - den lehnt die API ab
        Assert.Single(AnthropicAiClient.Body(new AiRequest("m", "ALL", new JsonArray(), 100))["system"]!.AsArray());
    }
}
