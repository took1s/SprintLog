using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SprintLog.Api.Data;
using SprintLog.Api.DTOs;
using SprintLog.Api.Endpoints;

namespace SprintLog.Api.Tests;

/// <summary>Einwilligungen: Nachweis mit Fassung und Zeit, Widerruf, und ohne Zustimmung geht nichts an die KI.</summary>
[Collection(ApiCollection.Name)]
public class ConsentTests
{
    private const string Url = "/api/profile/consents";
    private readonly SprintLogApiFactory _factory;

    public ConsentTests(SprintLogApiFactory factory)
    {
        _factory = factory;
        _factory.Ai.Reset();
    }

    private static async Task<ConsentsResponse> GetAsync(HttpClient client) =>
        await HttpAssert.JsonAsync<ConsentsResponse>(HttpStatusCode.OK, await client.GetAsync(Url));

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, string kind, bool granted, string? version = "v1") =>
        client.PutAsJsonAsync($"{Url}/{kind}", new { version, granted });

    [Theory]
    [InlineData("v1")]
    [InlineData(null)]
    public async Task Registration_stores_the_health_consent_when_given(string? version)
    {
        var client = _factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { username = "con_" + Guid.NewGuid().ToString("N")[..10], password = "correct-horse-battery", healthConsent = version });
        var token = await HttpAssert.JsonAsync<TokenResponse>(HttpStatusCode.Created, response);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);

        var consents = await GetAsync(client);

        Assert.Equal(version, consents.Health?.Version);
        Assert.Null(consents.Ai);
    }

    [Theory]
    [InlineData("/api/ai/ask")]
    [InlineData("/api/ai/plan")]
    [InlineData("/api/ai/analysis")]
    [InlineData("/api/ai/translate-program/1")]
    public async Task Without_ai_consent_nothing_is_sent_to_the_model(string path)
    {
        var user = await _factory.CreateUserAsync(aiConsent: false);

        var response = await user.Client.PostAsJsonAsync(path, new { question = "Was trainiere ich heute?" });

        await HttpAssert.StatusAsync(HttpStatusCode.Forbidden, response);
        Assert.Contains("ai_consent", await response.Content.ReadAsStringAsync());
        Assert.Empty(_factory.Ai.Requests);
    }

    [Fact]
    public async Task Withdrawing_stops_the_coach_and_keeps_the_proof()
    {
        var user = await _factory.CreateUserAsync(aiConsent: false);
        var question = new { question = "Was trainiere ich heute?" };

        await HttpAssert.StatusAsync(HttpStatusCode.OK, await PutAsync(user.Client, "ai", true));
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await PutAsync(user.Client, "ai", true)); // Wiederholung: keine zweite Zeile
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PostAsJsonAsync("/api/ai/ask", question));
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await PutAsync(user.Client, "ai", false, null));
        await HttpAssert.StatusAsync(HttpStatusCode.Forbidden, await user.Client.PostAsJsonAsync("/api/ai/ask", question));

        Assert.Null((await GetAsync(user.Client)).Ai);
        using var scope = _factory.Services.CreateScope();
        var row = Assert.Single(await scope.ServiceProvider.GetRequiredService<AppDbContext>().UserConsents.Where(c => c.UserId == user.UserId).ToListAsync());
        Assert.Equal("v1", row.Version);
        Assert.NotNull(row.WithdrawnAt);
    }

    [Fact]
    public async Task A_new_text_version_is_stored_next_to_the_old_one()
    {
        var user = await _factory.CreateUserAsync(aiConsent: false);
        await PutAsync(user.Client, "health", true, "v1");
        await PutAsync(user.Client, "health", true, "v2");

        Assert.Equal("v2", (await GetAsync(user.Client)).Health?.Version);
        using var scope = _factory.Services.CreateScope();
        Assert.Equal(2, await scope.ServiceProvider.GetRequiredService<AppDbContext>().UserConsents.CountAsync(c => c.UserId == user.UserId));
    }

    [Fact]
    public async Task Rejects_unknown_kinds_and_versions()
    {
        var user = await _factory.CreateUserAsync(aiConsent: false);
        await HttpAssert.StatusAsync(HttpStatusCode.NotFound, await PutAsync(user.Client, "ads", true));
        await HttpAssert.StatusAsync(HttpStatusCode.BadRequest, await PutAsync(user.Client, "ai", true, "nicht erlaubt!"));
        await HttpAssert.StatusAsync(HttpStatusCode.Unauthorized, await _factory.CreateClient().GetAsync(Url));
    }
}
