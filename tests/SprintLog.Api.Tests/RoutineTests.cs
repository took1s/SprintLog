using System.Net;
using System.Net.Http.Json;
using SprintLog.Api.DTOs;
using SprintLog.Api.Services;

namespace SprintLog.Api.Tests;

/// <summary>Routinen (Dehnen, Reha): Upsert per Client-Id (idempotent), Validierung, Isolation, Löschen, KI-Vorschlag und Prompt.</summary>
[Collection(ApiCollection.Name)]
public class RoutineTests
{
    private readonly SprintLogApiFactory _factory;

    public RoutineTests(SprintLogApiFactory factory)
    {
        _factory = factory;
        _factory.Ai.Reset();
    }

    private static string Today => DateTime.UtcNow.ToString("yyyy-MM-dd");
    private static string InDays(int d) => DateTime.UtcNow.AddDays(d).ToString("yyyy-MM-dd");

    private static object Rehab(object? done = null, string title = "Reha Oberschenkel") => new
    {
        title, kind = "rehab", days = 127, startDate = Today, endDate = InDays(21), reason = "Zerrung links, Physio-Freigabe",
        steps = new object[] { new { name = "Nordic Curls", dose = "2 x 5", exerciseId = Seed.Nordic }, new { name = "Brücke isometrisch", dose = "3 x 30 s", exerciseId = 999_999 } },
        doneDates = done,
    };

    private static async Task<List<RoutineResponse>> AllAsync(TestUser user) =>
        await HttpAssert.JsonAsync<List<RoutineResponse>>(HttpStatusCode.OK, await user.Client.GetAsync("/api/routines"));

    [Fact]
    public async Task Put_creates_then_updates_the_same_routine()
    {
        var user = await _factory.CreateUserAsync();
        var created = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-abc12345", Rehab()));
        Assert.Equal("rehab", created.Kind);
        Assert.Equal("user", created.Source);
        Assert.Equal(Seed.Nordic, created.Steps[0].ExerciseId);
        Assert.Null(created.Steps[1].ExerciseId); // unbekannte Übung -> nur Text

        // Wiederholtes PUT (Offline-Queue) + Haken für heute: überschreibt statt zu duplizieren
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-abc12345", Rehab(new[] { Today, Today }, "Reha OS links")));
        var r = Assert.Single(await AllAsync(user));
        Assert.Equal("Reha OS links", r.Title);
        Assert.Equal(new[] { DateOnly.Parse(Today) }, r.DoneDates);
    }

    [Fact]
    public async Task Several_times_per_day_keeps_at_most_that_many_ticks_per_day()
    {
        var user = await _factory.CreateUserAsync();
        var yesterday = InDays(-1);
        var r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-times0001", new
        {
            title = "Dehnen", kind = "mobility", days = 127, timesPerDay = 3, startDate = InDays(-3), endDate = InDays(10),
            steps = new[] { new { name = "Hüftbeuger", dose = "2 x 45 s" } },
            doneDates = new[] { Today, Today, Today, Today, yesterday },
        }));
        Assert.Equal(3, r.TimesPerDay);
        Assert.Equal(3, r.DoneDates.Count(d => d == DateOnly.Parse(Today)));
        Assert.Single(r.DoneDates, DateOnly.Parse(yesterday));

        var bad = await user.Client.PutAsJsonAsync("/api/routines/rt-times0001", new { title = "Dehnen", kind = "mobility", days = 127, timesPerDay = 9, startDate = Today, steps = new[] { new { name = "a" } } });
        Assert.Contains("timesPerDay", await HttpAssert.ValidationFieldsAsync(bad));
    }

    // ---------- Zwei Geräte ----------

    private static object Stretch(string[]? done = null, object[]? changes = null, int timesPerDay = 3) => new
    {
        title = "Dehnen", kind = "mobility", days = 127, timesPerDay, startDate = InDays(-3), endDate = InDays(10),
        steps = new[] { new { name = "Hüftbeuger", dose = "2 x 45 s" } }, doneDates = done, doneChanges = changes,
    };

    private static object Change(string day, int from, int to) => new { day, from, to };

    private static async Task<Dictionary<string, int>> PutStretchAsync(TestUser user, string id, object body)
    {
        var r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync($"/api/routines/{id}", body));
        return r.DoneDates.GroupBy(d => d).ToDictionary(g => g.Key.ToString("yyyy-MM-dd"), g => g.Count());
    }

    [Fact]
    public async Task Stale_second_device_keeps_the_ticks_of_the_first()
    {
        var user = await _factory.CreateUserAsync();
        var yesterday = InDays(-1);
        await PutStretchAsync(user, "rt-twodev01", Stretch([yesterday, yesterday], [Change(yesterday, 0, 2)]));
        // Gerät B kennt den Stand von gestern nicht und hakt heute ab
        var done = await PutStretchAsync(user, "rt-twodev01", Stretch([Today], [Change(Today, 0, 1)]));
        Assert.Equal(2, done[yesterday]);
        Assert.Equal(1, done[Today]);
        // Dieselbe Anfrage noch einmal (Antwort verloren): zählt nicht doppelt
        done = await PutStretchAsync(user, "rt-twodev01", Stretch([Today], [Change(Today, 0, 1)]));
        Assert.Equal(1, done[Today]);
    }

    [Fact]
    public async Task Removed_tick_does_not_come_back_from_a_stale_device()
    {
        var user = await _factory.CreateUserAsync();
        var yesterday = InDays(-1);
        await PutStretchAsync(user, "rt-twodev02", Stretch([yesterday], [Change(yesterday, 0, 1)]));
        await PutStretchAsync(user, "rt-twodev02", Stretch([], [Change(yesterday, 1, 0)]));
        // Gerät B hat den gelösten Haken noch in seiner Liste, geändert hat es nur heute
        var done = await PutStretchAsync(user, "rt-twodev02", Stretch([yesterday, Today], [Change(Today, 0, 1)]));
        Assert.False(done.ContainsKey(yesterday));
        Assert.Equal(1, done[Today]);
    }

    [Fact]
    public async Task Stale_device_with_fewer_rounds_per_day_does_not_cut_other_days()
    {
        var user = await _factory.CreateUserAsync();
        var yesterday = InDays(-1);
        await PutStretchAsync(user, "rt-twodev03", Stretch([yesterday, yesterday, yesterday], [Change(yesterday, 0, 3)]));
        var done = await PutStretchAsync(user, "rt-twodev03", Stretch([Today], [Change(Today, 0, 1)], timesPerDay: 1));
        Assert.Equal(3, done[yesterday]);
    }

    [Fact]
    public async Task Older_app_without_changes_can_add_but_not_erase_ticks()
    {
        var user = await _factory.CreateUserAsync();
        var yesterday = InDays(-1);
        await PutStretchAsync(user, "rt-twodev04", Stretch([yesterday, yesterday]));
        var done = await PutStretchAsync(user, "rt-twodev04", Stretch([yesterday, Today]));
        Assert.Equal(2, done[yesterday]);
        Assert.Equal(1, done[Today]);
    }

    [Fact]
    public async Task Simultaneous_ticks_from_two_devices_are_all_kept()
    {
        var user = await _factory.CreateUserAsync();
        await PutStretchAsync(user, "rt-twodev05", Stretch([], []));
        var days = Enumerable.Range(0, 12).Select(i => InDays(-i)).ToArray();
        await Task.WhenAll(days.Select(d => PutStretchAsync(user, "rt-twodev05", Stretch([d], [Change(d, 0, 1)]))));
        Assert.Equal(12, Assert.Single(await AllAsync(user)).DoneDates.Count);
    }

    private static object Pain(object[]? pain, object[]? changes) => new
    {
        title = "Reha", kind = "rehab", days = 127, startDate = InDays(-3), endDate = InDays(10), steps = new[] { new { name = "Brücke" } }, pain, painChanges = changes,
    };

    private static async Task<Dictionary<string, int>> PutPainAsync(TestUser user, string id, object body)
    {
        var r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync($"/api/routines/{id}", body));
        return r.Pain.ToDictionary(p => p.Day.ToString("yyyy-MM-dd"), p => p.Level);
    }

    [Fact]
    public async Task Stale_second_device_neither_erases_nor_restores_pain_values()
    {
        var user = await _factory.CreateUserAsync();
        var (older, yesterday) = (InDays(-2), InDays(-1));
        await PutPainAsync(user, "rt-pain0101", Pain([new { day = older, level = 6 }], null));
        await PutPainAsync(user, "rt-pain0101", Pain([new { day = yesterday, level = 4 }], [new { day = yesterday, level = (int?)4 }, new { day = older, level = (int?)null }]));
        // Gerät B kennt nur den alten Stand und trägt heute ein
        var pain = await PutPainAsync(user, "rt-pain0101", Pain([new { day = older, level = 6 }, new { day = Today, level = 2 }], [new { day = Today, level = (int?)2 }]));
        Assert.Equal(new Dictionary<string, int> { [yesterday] = 4, [Today] = 2 }, pain);
        // Nur ein Haken: nichts an den Werten ändert sich
        Assert.Equal(pain, await PutPainAsync(user, "rt-pain0101", Pain([], [])));
        // Ältere App ohne painChanges: kann ergänzen und ändern, aber nicht löschen
        pain = await PutPainAsync(user, "rt-pain0101", Pain([new { day = Today, level = 3 }], null));
        Assert.Equal(new Dictionary<string, int> { [yesterday] = 4, [Today] = 3 }, pain);
    }

    [Fact]
    public async Task New_routine_takes_all_pain_values_and_invalid_changes_are_rejected()
    {
        var user = await _factory.CreateUserAsync();
        var pain = await PutPainAsync(user, "rt-pain0102", Pain([new { day = InDays(-1), level = 5 }], []));
        Assert.Equal(5, pain[InDays(-1)]);
        foreach (var bad in new object[] { new { day = Today, level = 11 }, new { day = InDays(5), level = 1 } })
            Assert.Contains("painChanges", await HttpAssert.ValidationFieldsAsync(await user.Client.PutAsJsonAsync("/api/routines/rt-pain0102", Pain([], [bad]))));
    }

    [Fact]
    public async Task Tick_from_a_stale_device_keeps_the_newer_texts()
    {
        var user = await _factory.CreateUserAsync();
        object Body(string title, int days, int timesPerDay, string step, string[] times, bool? contentChanged, object[] changes) => new
        {
            title, kind = "mobility", days, timesPerDay, times, startDate = InDays(-3), endDate = InDays(10),
            steps = new[] { new { name = step } }, doneChanges = changes, contentChanged,
        };
        const string url = "/api/routines/rt-content1";
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync(url, Body("Alt", 127, 1, "Alt", ["08:00"], true, [])));
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync(url, Body("Neu", 31, 3, "Neu", ["07:00", "12:00", "20:00"], true, [Change(Today, 0, 2)])));

        // Gerät B kennt nur den alten Text (1x am Tag) und hakt gestern ab
        var r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK,
            await user.Client.PutAsJsonAsync(url, Body("Alt", 127, 1, "Alt", ["08:00"], false, [Change(InDays(-1), 0, 1)])));
        Assert.Equal(("Neu", 31, 3, "Neu"), (r.Title, r.Days, r.TimesPerDay, r.Steps.Single().Name));
        Assert.Equal(new[] { "07:00", "12:00", "20:00" }, r.Times);
        Assert.Equal(3, r.DoneDates.Count);

        // Ältere App ohne contentChanged: wie bisher gilt der letzte Stand
        r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync(url, Body("Älter", 127, 3, "Neu", ["07:00"], null, [])));
        Assert.Equal("Älter", r.Title);
    }

    [Fact]
    public async Task Invalid_tick_changes_are_rejected()
    {
        var user = await _factory.CreateUserAsync();
        foreach (var bad in new[] { Change(InDays(5), 0, 1), Change(Today, 0, 7), Change(Today, -1, 1) })
        {
            var res = await user.Client.PutAsJsonAsync("/api/routines/rt-twodev06", Stretch([], [bad]));
            Assert.Contains("doneChanges", await HttpAssert.ValidationFieldsAsync(res));
        }
    }

    [Fact]
    public async Task Invalid_values_are_rejected_with_field_errors()
    {
        var user = await _factory.CreateUserAsync();
        var res = await user.Client.PutAsJsonAsync("/api/routines/rt-bad12345", new
        {
            title = "", kind = "yoga", days = 0, startDate = Today, endDate = InDays(-3), reason = new string('x', 301),
            steps = Array.Empty<object>(), doneDates = new[] { InDays(5) },
        });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        var fields = await HttpAssert.ValidationFieldsAsync(res);
        foreach (var f in new[] { "title", "kind", "days", "endDate", "reason", "steps", "doneDates" }) Assert.Contains(f, fields);

        var badId = await user.Client.PutAsJsonAsync("/api/routines/x", Rehab());
        Assert.Equal(HttpStatusCode.BadRequest, badId.StatusCode);
    }

    [Fact]
    public async Task Routines_are_private_and_delete_is_idempotent()
    {
        var a = await _factory.CreateUserAsync();
        var b = await _factory.CreateUserAsync();
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await a.Client.PutAsJsonAsync("/api/routines/rt-shared01", Rehab()));
        // Gleiche Client-Id bei einem anderen Nutzer: eigene Routine, keine Überschneidung
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await b.Client.PutAsJsonAsync("/api/routines/rt-shared01", Rehab(title: "Von B")));
        Assert.Equal("Reha Oberschenkel", Assert.Single(await AllAsync(a)).Title);

        await HttpAssert.StatusAsync(HttpStatusCode.NoContent, await b.Client.DeleteAsync("/api/routines/rt-shared01"));
        await HttpAssert.StatusAsync(HttpStatusCode.NoContent, await b.Client.DeleteAsync("/api/routines/rt-shared01"));
        Assert.Empty(await AllAsync(b));
        Assert.Single(await AllAsync(a));
    }

    [Fact]
    public async Task Coach_sees_routines_with_adherence_and_proposes_a_sanitized_card()
    {
        var user = await _factory.CreateUserAsync();
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-rehab001", Rehab(new[] { Today })));

        _factory.Ai.Reply = (req, n) =>
        {
            if (n > 0) return AiResponse.FromText("Hier deine Dehnroutine bis Monatsende.");
            Assert.Contains("<routines", req.System);
            Assert.Contains("id rt-rehab001 | Reha Oberschenkel | rehab | active | daily", req.System);
            Assert.Contains("done 1/1 scheduled days", req.System);
            Assert.Contains(req.Tools!, t => t.Name == AiTools.ProposeRoutine);
            return AiResponse.FromTool(AiTools.ProposeRoutine, new
            {
                title = "Dehnen nach dem Training - Hüftbeuger, Adduktoren, Waden", kind = "mobility", days = new[] { 0, 2, 4, 9 },
                endDate = InDays(20), reason = "Hüfte steif nach Sprints",
                steps = new object[] { new { name = "Hüftbeuger-Dehnung", dose = "2 x 45 s je Seite" }, new { exerciseId = Seed.Plank }, new { name = "" } },
            });
        };
        var res = await HttpAssert.JsonAsync<AiAskResponse>(HttpStatusCode.OK,
            await user.Client.PostAsJsonAsync("/api/ai/ask", new { question = "Gib mir eine Dehnroutine bis Monatsende" }));
        var card = Assert.Single(res.Actions);
        Assert.Equal("routine", (string?)card["type"]);
        var r = card["routine"]!;
        Assert.Equal(40, ((string)r["title"]!).Length);           // gekürzt
        Assert.Equal(0b10101, (int)r["days"]!);                  // Mo, Mi, Fr; 9 verworfen
        Assert.Equal(Today, (string?)r["startDate"]);
        Assert.Equal(2, r["steps"]!.AsArray().Count);             // leerer Schritt raus
        Assert.Equal("Plank", (string?)r["steps"]![1]!["name"]);  // Name aus dem Katalog
        Assert.Null(card["replacesId"]);
    }

    [Fact]
    public async Task Coach_can_end_an_existing_routine_but_not_invent_one()
    {
        var user = await _factory.CreateUserAsync();
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-rehab002", Rehab()));
        string? toolResult = null;
        _factory.Ai.Reply = (req, n) => n switch
        {
            0 => AiResponse.FromTool(AiTools.ProposeRoutine, new { title = "X", kind = "rehab", days = new[] { 1 }, steps = new[] { new { name = "a" } }, replacesId = "rt-unknown1" }),
            1 => AiResponse.FromTool(AiTools.ProposeRoutine, new { title = "Reha Oberschenkel", kind = "rehab", days = new[] { 0, 1, 2, 3, 4, 5, 6 }, endDate = Today,
                reason = "Beschwerdefrei", steps = new[] { new { name = "Nordic Curls", dose = "2 x 5" } }, replacesId = "rt-rehab002" }, "toolu_2"),
            _ => AiResponse.FromText((toolResult = req.Messages.ToJsonString()) is null ? "" : "Routine beendet."),
        };
        var res = await HttpAssert.JsonAsync<AiAskResponse>(HttpStatusCode.OK,
            await user.Client.PostAsJsonAsync("/api/ai/ask", new { question = "Bein ist wieder gut" }));
        Assert.Contains("not found", toolResult);
        var card = Assert.Single(res.Actions);
        Assert.Equal("rt-rehab002", (string?)card["replacesId"]);
        Assert.Equal(127, (int)card["routine"]!["days"]!);
        Assert.Equal(Today, (string?)card["routine"]!["startDate"]); // Beginn der bestehenden Routine
        Assert.Equal(Today, (string?)card["routine"]!["endDate"]);
    }

    [Fact]
    public async Task Times_per_round_and_pain_are_normalized_and_kept()
    {
        var user = await _factory.CreateUserAsync();
        var body = new
        {
            title = "Dehnen 3x", kind = "rehab", days = 127, timesPerDay = 2, startDate = InDays(-5), endDate = InDays(10),
            steps = new[] { new { name = "Hüftbeuger", dose = "2 x 45 s" } },
            // unsortiert, doppelt, mehr als Durchgänge -> sortiert, eindeutig, gekürzt
            times = new[] { "20:00", "08:00", "08:00", "13:00" },
            pain = new[] { new { day = InDays(-2), level = 5 }, new { day = InDays(-1), level = 4 }, new { day = InDays(-1), level = 3 } },
        };
        var r = await HttpAssert.JsonAsync<RoutineResponse>(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-pain0001", body));
        Assert.Equal(new[] { "08:00", "13:00" }, r.Times);
        Assert.Equal(new[] { 5, 3 }, r.Pain.Select(p => p.Level)); // ein Wert je Tag, der letzte gilt

        // Ältere App ohne times/pain im Request: Gespeichertes bleibt
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-pain0001", new
        {
            title = "Dehnen 3x", kind = "rehab", days = 127, timesPerDay = 2, startDate = InDays(-5), endDate = InDays(10), steps = new[] { new { name = "Hüftbeuger" } },
        }));
        var again = Assert.Single(await AllAsync(user));
        Assert.Equal(new[] { "08:00", "13:00" }, again.Times);
        Assert.Equal(2, again.Pain.Count);

        var bad = await user.Client.PutAsJsonAsync("/api/routines/rt-pain0001", new
        {
            title = "x", kind = "rehab", days = 127, startDate = Today, steps = new[] { new { name = "a" } },
            times = new[] { "25:00", "8:00" }, pain = new[] { new { day = Today, level = 11 } },
        });
        var fields = await HttpAssert.ValidationFieldsAsync(bad);
        Assert.Contains("times", fields);
        Assert.Contains("pain", fields);
    }

    [Fact]
    public async Task Coach_sees_pain_trend_and_times_and_can_set_times()
    {
        var user = await _factory.CreateUserAsync();
        await HttpAssert.StatusAsync(HttpStatusCode.OK, await user.Client.PutAsJsonAsync("/api/routines/rt-pain0002", new
        {
            title = "Reha Wade", kind = "rehab", days = 127, timesPerDay = 1, startDate = InDays(-12), endDate = InDays(10),
            steps = new[] { new { name = "Wadenheben", dose = "3 x 15" } }, times = new[] { "18:30" },
            pain = new[] { new { day = InDays(-10), level = 6 }, new { day = InDays(-8), level = 5 }, new { day = InDays(-2), level = 3 }, new { day = Today, level = 2 } },
        }));
        _factory.Ai.Reply = (req, n) =>
        {
            if (n > 0) return AiResponse.FromText("Ok.");
            Assert.Contains("at 18:30", req.System);
            Assert.Contains("pain 0-10 last 14 days (old->new): 6,5,3,2; latest 2/10 today; trend falling", req.System);
            return AiResponse.FromTool(AiTools.ProposeRoutine, new
            {
                title = "Dehnen", kind = "mobility", days = new[] { 0, 1, 2, 3, 4, 5, 6 }, timesPerDay = 3, endDate = InDays(14), reason = "Steif",
                times = new[] { "20:00", "8:00", "07:30", "12:00", "x" }, steps = new[] { new { name = "Hüftbeuger" } },
            });
        };
        var res = await HttpAssert.JsonAsync<AiAskResponse>(HttpStatusCode.OK, await user.Client.PostAsJsonAsync("/api/ai/ask", new { question = "Dehnen 3x täglich" }));
        var times = Assert.Single(res.Actions)["routine"]!["times"]!.AsArray().Select(x => (string?)x).ToList();
        Assert.Equal(new[] { "07:30", "12:00", "20:00" }, times);
    }

    [Fact]
    public void Pain_text_is_empty_without_recent_values()
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        Assert.Equal(string.Empty, AiTools.PainText(null, today));
        Assert.Equal(string.Empty, AiTools.PainText([new SprintLog.Api.Models.RoutinePain { Day = today.AddDays(-30), Level = 4 }], today));
        Assert.Contains("trend n/a", AiTools.PainText([new SprintLog.Api.Models.RoutinePain { Day = today, Level = 4 }], today));
    }
}
