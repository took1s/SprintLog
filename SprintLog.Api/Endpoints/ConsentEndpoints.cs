using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using SprintLog.Api.Data;
using SprintLog.Api.Infrastructure;
using SprintLog.Api.Models;

namespace SprintLog.Api.Endpoints;

public record ConsentState(string Version, DateTime GrantedAt);
public record ConsentsResponse(ConsentState? Health, ConsentState? Ai);
public record ConsentInput(string? Version, bool Granted);

/// <summary>Einwilligungen lesen, erteilen und widerrufen. PUT ist idempotent (offline nachreichbar).</summary>
public static class ConsentEndpoints
{
    private static readonly Regex VersionPattern = new("^[A-Za-z0-9.-]{1,20}$", RegexOptions.Compiled);
    internal static bool IsValidVersion(string? version) => version is not null && VersionPattern.IsMatch(version);

    public static void MapConsentEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/profile/consents").RequireAuthorization().WithTags("Profile");
        group.MapGet("/", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
            http.User.GetUserId() is { } userId ? Results.Ok(await LoadAsync(db, userId, ct)) : Results.Unauthorized());
        group.MapPut("/{kind}", Put);
    }

    /// <summary>Darf die Zusammenfassung dieses Nutzers an Anthropic gehen?</summary>
    internal static Task<bool> HasAiAsync(AppDbContext db, int userId, CancellationToken ct) =>
        db.UserConsents.AnyAsync(c => c.UserId == userId && c.Kind == UserConsent.Ai && c.WithdrawnAt == null, ct);

    private static async Task<ConsentsResponse> LoadAsync(AppDbContext db, int userId, CancellationToken ct)
    {
        var active = await db.UserConsents.AsNoTracking().Where(c => c.UserId == userId && c.WithdrawnAt == null)
            .OrderByDescending(c => c.Id).ToListAsync(ct);
        ConsentState? Latest(string kind) => active.FirstOrDefault(c => c.Kind == kind) is { } c ? new ConsentState(c.Version, c.GrantedAt) : null;
        return new ConsentsResponse(Latest(UserConsent.Health), Latest(UserConsent.Ai));
    }

    private static async Task<IResult> Put(string kind, ConsentInput input, HttpContext http, AppDbContext db, TimeProvider time, CancellationToken ct)
    {
        if (http.User.GetUserId() is not { } userId) return Results.Unauthorized();
        if (!UserConsent.Kinds.Contains(kind)) return Results.NotFound();
        var errors = new ValidationErrors().AddIf(input.Granted && !IsValidVersion(input.Version), "version", "Unknown version.");
        if (errors.HasErrors) return errors.ToResult();

        var now = time.GetUtcNow().UtcDateTime;
        var active = await db.UserConsents.Where(c => c.UserId == userId && c.Kind == kind && c.WithdrawnAt == null).ToListAsync(ct);
        if (!input.Granted)
            foreach (var c in active) c.WithdrawnAt = now;
        else if (active.All(c => c.Version != input.Version))
            db.UserConsents.Add(new UserConsent { UserId = userId, Kind = kind, Version = input.Version!, GrantedAt = now });
        await db.SaveChangesAsync(ct);
        return Results.Ok(await LoadAsync(db, userId, ct));
    }
}
