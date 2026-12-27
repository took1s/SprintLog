using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;

namespace SprintLog.Api.Tests;

[Collection(ApiCollection.Name)]
public class InfrastructureTests
{
    private readonly SprintLogApiFactory _factory;

    public InfrastructureTests(SprintLogApiFactory factory) => _factory = factory;

    [Fact]
    public async Task Health_endpoint_reports_healthy_database()
    {
        var response = await _factory.CreateClient().GetAsync("/health");

        await HttpAssert.StatusAsync(HttpStatusCode.OK, response);
        Assert.Equal("Healthy", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Static_frontend_is_served_with_security_headers()
    {
        var response = await _factory.CreateClient().GetAsync("/");

        await HttpAssert.StatusAsync(HttpStatusCode.OK, response);
        Assert.Contains("SprintLog", await response.Content.ReadAsStringAsync());
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        var csp = response.Headers.GetValues("Content-Security-Policy").Single();
        Assert.Contains("script-src 'self'", csp);
        Assert.DoesNotContain("unsafe-eval", csp);
        Assert.DoesNotContain("unsafe-inline", csp);
    }

    [Fact]
    public async Task Login_is_rate_limited()
    {
        using var limited = _factory.WithWebHostBuilder(b => b.ConfigureAppConfiguration(c =>
            c.AddInMemoryCollection(new Dictionary<string, string?> { ["RateLimiting:AuthPermitLimit"] = "3" })));
        var client = limited.CreateClient();

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 5; i++)
        {
            var response = await client.PostAsJsonAsync("/api/auth/login", new { username = "nobody", password = "wrong-password" });
            statuses.Add(response.StatusCode);
        }

        Assert.Equal(3, statuses.Count(s => s == HttpStatusCode.Unauthorized));
        Assert.Equal(2, statuses.Count(s => s == HttpStatusCode.TooManyRequests));
    }

    /// <summary>Anmeldeversuch, wie er bei Render ankommt: Client, Cloudflare und ein interner Proxy, der für alle gleich ist.</summary>
    private static async Task<HttpStatusCode> TryLoginAsync(HttpClient client, string ip, string? forged = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new { username = "nobody", password = "wrong-password" })
        };
        request.Headers.Add("CF-Connecting-IP", ip);
        request.Headers.Add("X-Forwarded-For", $"{(forged is null ? "" : forged + ", ")}{ip}, 172.71.10.10, 10.21.157.68");
        return (await client.SendAsync(request)).StatusCode;
    }

    private HttpClient LimitedClient(bool onRender) => _factory.WithWebHostBuilder(b => b.ConfigureAppConfiguration(c =>
        c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["RateLimiting:AuthPermitLimit"] = "3",
            ["RENDER"] = onRender ? "true" : null
        }))).CreateClient();

    [Fact]
    public async Task Login_limit_behind_render_counts_each_person_separately()
    {
        var client = LimitedClient(onRender: true);
        for (var i = 0; i < 3; i++) Assert.Equal(HttpStatusCode.Unauthorized, await TryLoginAsync(client, "203.0.113.7"));
        Assert.Equal(HttpStatusCode.TooManyRequests, await TryLoginAsync(client, "203.0.113.7"));

        Assert.Equal(HttpStatusCode.Unauthorized, await TryLoginAsync(client, "198.51.100.23"));
    }

    [Fact]
    public async Task Login_limit_cannot_be_bypassed_with_a_forged_forwarded_address()
    {
        var client = LimitedClient(onRender: true);
        for (var i = 0; i < 3; i++) await TryLoginAsync(client, "203.0.113.7", forged: $"192.0.2.{i}");
        Assert.Equal(HttpStatusCode.TooManyRequests, await TryLoginAsync(client, "203.0.113.7", forged: "192.0.2.99"));
    }

    [Fact]
    public async Task Login_limit_treats_one_ipv6_network_as_one_person()
    {
        var client = LimitedClient(onRender: true);
        for (var i = 1; i <= 3; i++) await TryLoginAsync(client, $"2001:db8:1:2::{i}");
        Assert.Equal(HttpStatusCode.TooManyRequests, await TryLoginAsync(client, "2001:db8:1:2:ffff::9"));
        Assert.Equal(HttpStatusCode.Unauthorized, await TryLoginAsync(client, "2001:db8:1:3::1"));
    }

    [Fact]
    public async Task Edge_header_is_ignored_outside_render()
    {
        var client = LimitedClient(onRender: false);
        for (var i = 1; i <= 3; i++) await TryLoginAsync(client, $"203.0.113.{i}");
        Assert.Equal(HttpStatusCode.TooManyRequests, await TryLoginAsync(client, "203.0.113.99"));
    }
}
