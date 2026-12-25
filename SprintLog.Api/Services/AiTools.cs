using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using SprintLog.Api.Data;
using SprintLog.Api.DTOs;
using SprintLog.Api.Endpoints;
using SprintLog.Api.Models;

namespace SprintLog.Api.Services;

/// <summary>
/// Werkzeuge des KI-Coachs. Statistik-Werkzeuge rechnen exakt auf dem Server (die KI rät keine Zahlen), Vorschlags-Werkzeuge
/// ändern nichts - sie erzeugen Karten, die der Nutzer selbst bestätigt. Alle Abfragen sind auf den eigenen Nutzer beschränkt.
/// </summary>
public sealed class AiTools(AppDbContext db, TimeProvider time, CoachMemoryService memory)
{
    public const string ProposeProgram = "propose_program";
    public const string ProposeProgramUpdate = "propose_program_update";
    public const string ProposeGoal = "propose_goal";
    public const string ProposeSchedule = "propose_schedule";
    public const string SubmitReport = "submit_report";
    public const string Remember = "remember";
    public const string ForgetMemory = "forget_memory";
    public const string ProposeWorkoutChange = "propose_workout_change";
    public const string ProposeRoutine = "propose_routine";
    public const string ProposeSession = "propose_session";
    public const string CreateExercise = "create_exercise";
    /// <summary>Höchstens so viele neue Übungen pro Antwort und insgesamt vom Coach - gegen Katalog-Wildwuchs.</summary>
    public const int MaxCoachExercisesPerAnswer = 3;
    public const int MaxCoachExercisesTotal = 60;
    public const int MaxWorkoutOps = 10;

    /// <summary>Gedächtnis-Änderungen dieser Anfrage (Hinweise im Chat). AiTools lebt pro Request.</summary>
    public List<MemoryChangeDto> MemoryChanges { get; } = new();

    /// <summary>Vom Coach in dieser Anfrage neu angelegte Übungen (Hinweis im Chat mit "Rückgängig").</summary>
    public List<ExerciseDto> ExercisesAdded { get; } = new();
    private const int MaxResultChars = 9_000;

    private static JsonObject Schema(string json) => JsonNode.Parse(json)!.AsObject();

    // ---------- Definitionen ----------

    public static readonly AiTool ExerciseHistory = new("get_exercise_history",
        "Session-by-session history of one exercise: work sets, best set, estimated 1RM (Epley) or best time, and the trend. Use for progress and plateau questions.",
        Schema("""{"type":"object","required":["exercise"],"properties":{"exercise":{"type":"string","description":"Exercise id or (English) name from the catalog"},"weeks":{"type":"integer","description":"How far back, 1-52 (default 12)"}}}"""));

    public static readonly AiTool PersonalRecords = new("get_personal_records",
        "Personal records: best estimated 1RM per strength exercise, best times per sprint distance, longest holds - with dates.",
        Schema("""{"type":"object","properties":{"limit":{"type":"integer","description":"Max entries per group, 1-30 (default 15)"}}}"""));

    public static readonly AiTool TrainingSummary = new("get_training_summary",
        "Weekly training summary: sessions by type, matches, work sets, tonnage, sprint reps, session load (sRPE x minutes) and average weekly work sets per muscle group.",
        Schema("""{"type":"object","properties":{"weeks":{"type":"integer","description":"Number of weeks, 1-26 (default 8)"}}}"""));

    public static readonly AiTool WellnessTrend = new("get_wellness_trend",
        "Daily check-ins (1-5, higher is better; soreness 5 = no soreness) with averages, sleep hours and low days.",
        Schema("""{"type":"object","properties":{"days":{"type":"integer","description":"7-90 (default 28)"}}}"""));

    public static readonly AiTool MatchStats = new("get_match_stats",
        "Logged matches with minutes, goals, assists, opponent and effort.",
        Schema("""{"type":"object","properties":{"weeks":{"type":"integer","description":"1-52 (default 26)"}}}"""));

    public static readonly AiTool SearchExercises = new("search_exercises",
        "Find exercises in the athlete's catalog by name, muscle group or category. Returns ids for proposals.",
        Schema("""{"type":"object","required":["query"],"properties":{"query":{"type":"string"},"limit":{"type":"integer"}}}"""));

    public static readonly AiTool ProposeProgramTool = new(ProposeProgram,
        "Propose a complete training program. The athlete sees it as a card and decides whether to save it. Only catalog exercise ids.",
        Schema("""
        {"type":"object","required":["name","goal","weeks","days","summary"],"properties":{
          "name":{"type":"string"},
          "goal":{"type":"string","enum":["Strength","Hypertrophy","Speed","General","Rehab"]},
          "weeks":{"type":"integer","minimum":2,"maximum":12},
          "summary":{"type":"string","description":"2-3 sentences why this program fits"},
          "days":{"type":"array","minItems":1,"maxItems":6,"items":{"type":"object","required":["name","exercises"],"properties":{
            "name":{"type":"string"},"notes":{"type":"string"},
            "exercises":{"type":"array","minItems":1,"maxItems":10,"items":{"type":"object","required":["exerciseId","sets"],"properties":{
              "exerciseId":{"type":"integer"},"sets":{"type":"integer"},"repsMin":{"type":"integer"},"repsMax":{"type":"integer"},
              "distance":{"type":"number","description":"meters"},"time":{"type":"number","description":"seconds"},
              "targetRpe":{"type":"number"},"restSeconds":{"type":"integer"},"note":{"type":"string"}}}}}}}}}
        """));

    public static readonly AiTool ProposeGoalTool = new(ProposeGoal,
        "Propose a strength goal (e.g. back squat 100 kg x 3 by a date). The athlete confirms it in the app.",
        Schema("""{"type":"object","required":["exerciseId","targetWeight","targetReps","reason"],"properties":{"exerciseId":{"type":"integer"},"targetWeight":{"type":"number"},"targetReps":{"type":"integer"},"targetDate":{"type":"string","description":"yyyy-MM-dd, optional"},"reason":{"type":"string"}}}"""));

    public static readonly AiTool ProposeScheduleTool = new(ProposeSchedule,
        "Propose the weekly schedule of the active program: own training days, match days and the club's team training days (0 = Monday ... 6 = Sunday). " +
        "Team days may coincide with own training days (double day), never with match days. Omit teamDays to keep them as they are. The athlete confirms it.",
        Schema("""{"type":"object","required":["trainingDays","matchDays","reason"],"properties":{"trainingDays":{"type":"array","items":{"type":"integer"}},"matchDays":{"type":"array","items":{"type":"integer"}},"teamDays":{"type":"array","items":{"type":"integer"},"description":"Club team training days; omit to keep"},"reason":{"type":"string"}}}"""));

    public static readonly AiTool SubmitReportTool = new(SubmitReport,
        "Submit the final analysis report.",
        Schema("""
        {"type":"object","required":["headline","summary","sections","recommendations","nextWeekFocus"],"properties":{
          "headline":{"type":"string","description":"One sentence verdict"},
          "summary":{"type":"string","description":"2-4 sentences"},
          "sections":{"type":"array","minItems":2,"maxItems":6,"items":{"type":"object","required":["title","status","points"],"properties":{
            "area":{"type":"string","enum":["load","strength","speed","recovery","consistency","injury","matches","body"]},
            "title":{"type":"string"},"status":{"type":"string","enum":["good","watch","risk"]},
            "points":{"type":"array","maxItems":4,"items":{"type":"string"}}}}},
          "recommendations":{"type":"array","minItems":1,"maxItems":3,"items":{"type":"object","required":["title","why","action"],"properties":{
            "title":{"type":"string"},"why":{"type":"string"},"action":{"type":"string"}}}},
          "nextWeekFocus":{"type":"string"}}}
        """));

    public static readonly AiTool Programs = new("get_programs",
        "All training programs of the athlete and the full details of one (default: the active one): every day with every exercise and its prescription (sets, reps, distance/time, RPE, rest, %1RM, weekly steps, notes), the week plan, the current program week and adherence (how often each day was completed in the last 4 weeks, last date).",
        Schema("""{"type":"object","properties":{"programId":{"type":"integer","description":"Optional; default is the active program"}}}"""));

    public static readonly AiTool LoadMetrics = new("get_load_metrics",
        "Training load monitoring (session RPE x minutes): daily loads, 7-day acute and 28-day chronic load, rolling and EWMA acute:chronic ratio, monotony and strain (Foster), week-to-week change. Use for overload / injury-risk and readiness questions.",
        Schema("""{"type":"object","properties":{"days":{"type":"integer","description":"28-84 (default 42)"}}}"""));

    public static readonly AiTool ProposeProgramUpdateTool = new(ProposeProgramUpdate,
        "Propose changes to an EXISTING program (default: active). Send the complete new version of every day: keep dayId for days that stay (their history is kept), omit dayId for new days, leave out days to remove. The athlete sees a diff card and applies it. Call get_programs first.",
        Schema("""
        {"type":"object","required":["programId","days","changes"],"properties":{
          "programId":{"type":"integer"},
          "name":{"type":"string"},"weeks":{"type":"integer"},
          "changes":{"type":"array","maxItems":8,"items":{"type":"string"},"description":"Short list of what changes and why, in the athlete's language"},
          "days":{"type":"array","minItems":1,"maxItems":7,"items":{"type":"object","required":["name","exercises"],"properties":{
            "dayId":{"type":"integer"},"name":{"type":"string"},"notes":{"type":"string"},
            "exercises":{"type":"array","minItems":1,"maxItems":12,"items":{"type":"object","required":["exerciseId","sets"],"properties":{
              "exerciseId":{"type":"integer"},"sets":{"type":"integer"},"repsMin":{"type":"integer"},"repsMax":{"type":"integer"},
              "distance":{"type":"number","description":"meters"},"time":{"type":"number","description":"seconds"},
              "targetRpe":{"type":"number"},"restSeconds":{"type":"integer"},"note":{"type":"string"}}}}}}}}}
        """));

    public static readonly AiTool RememberTool = new(Remember,
        "Save a durable fact about the athlete to your long-term memory (kept across chats and devices; the athlete sees it and can undo or delete it). " +
        "Save: goals and deadlines, injuries/pain and their current status, health limits, fixed schedule (team training days, match day, shifts), " +
        "preferences (training times, likes/dislikes), equipment and facilities, how the athlete responds to training (e.g. 'knee hurts after deep squats', 'sleeps badly after late sessions'), " +
        "decisions you agreed on (e.g. 'no heavy legs on MD-2 for the next 4 weeks'). " +
        "Do NOT save: things already stored in the app (workouts, records, the plan, profile fields), one-off small talk, guesses, anything the athlete asks you not to keep. " +
        "One fact per entry, short, third person, in the athlete's language; add the date for time-bound facts. Update instead of duplicating (replacesId).",
        Schema("""
        {"type":"object","required":["content","category"],"properties":{
          "content":{"type":"string","description":"One fact, max 300 characters"},
          "category":{"type":"string","enum":["injury","health","goal","schedule","preference","equipment","insight","other"]},
          "importance":{"type":"integer","minimum":1,"maximum":3,"description":"3 = critical (injury, hard limit), 2 = important (default), 1 = minor"},
          "expiresInDays":{"type":"integer","minimum":1,"maximum":365,"description":"Only for temporary facts (current pain, a trip, exam weeks)"},
          "replacesId":{"type":"integer","description":"Id from coach_memory to update that entry instead of adding a new one"}}}
        """));

    public static readonly AiTool ForgetMemoryTool = new(ForgetMemory,
        "Delete a memory entry that is wrong or no longer true (e.g. an injury has healed, the match day changed - then remember the new fact). Id from coach_memory.",
        Schema("""{"type":"object","required":["id"],"properties":{"id":{"type":"integer"}}}"""));

    public static readonly AiTool ProposeWorkoutChangeTool = new(ProposeWorkoutChange,
        "Change the workout the athlete is doing RIGHT NOW (see live_workout). The athlete sees a card and applies it with one tap. " +
        "Operations: add (new exercise with sets and targets), replace (swap exerciseId for withExerciseId, e.g. machine busy or pain), " +
        "remove (drop an exercise that has no logged sets yet), adjust (new targets for the REMAINING sets: sets = how many more, reps, weight in kg, time in s, distance in m, targetRpe). " +
        "For assisted machines weight = assistance (less = harder). Only catalog ids. Never claim the workout was changed before the athlete applies it.",
        Schema("""
        {"type":"object","required":["changes","operations"],"properties":{
          "changes":{"type":"array","maxItems":6,"items":{"type":"string"},"description":"Short reasons per change, in the athlete's language"},
          "operations":{"type":"array","minItems":1,"maxItems":10,"items":{"type":"object","required":["op","exerciseId"],"properties":{
            "op":{"type":"string","enum":["add","replace","remove","adjust"]},
            "exerciseId":{"type":"integer"},"withExerciseId":{"type":"integer","description":"replace only"},
            "sets":{"type":"integer","minimum":1,"maximum":10},"reps":{"type":"integer","minimum":1,"maximum":50},
            "weight":{"type":"number","minimum":0,"maximum":500},"time":{"type":"number","description":"seconds"},"distance":{"type":"number","description":"meters"},
            "targetRpe":{"type":"number","minimum":5,"maximum":10},"note":{"type":"string","description":"max 120 characters"}}}}}}
        """));

    public static readonly AiTool ProposeRoutineTool = new(ProposeRoutine,
        "Propose a routine next to the training plan: a short recurring task with a period, e.g. daily hamstring rehab for 3 weeks, " +
        "stretching after every session until the end of the month, ankle prevention on training days. The athlete sees a card and adds it with one tap; " +
        "the app shows it as a checklist on the scheduled days until endDate. To change or end an existing routine (see <routines>), send its id as replacesId " +
        "with the complete new version (to end it, set endDate to today). Steps are concrete: name + dose; link catalog exercises via exerciseId when one fits (the app shows its animation). " +
        "For rehab routines the athlete logs pain 0-10 when ticking (see <routines>): progress the load only while pain stays low (<= 3/10) and is not rising.",
        Schema("""
        {"type":"object","required":["title","kind","days","steps","reason"],"properties":{
          "title":{"type":"string","description":"max 40 characters, in the athlete's language"},
          "kind":{"type":"string","enum":["mobility","rehab","prevention","activation","recovery","other"]},
          "days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"description":"Weekdays 0 = Monday ... 6 = Sunday; all 7 = daily"},
          "timesPerDay":{"type":"integer","minimum":1,"maximum":6,"description":"How often per scheduled day, e.g. 3 for 'stretch 3x daily' (default 1)"},
          "times":{"type":"array","items":{"type":"string"},"maxItems":6,"description":"Optional clock time per round, 'HH:mm' 24h, e.g. ['08:00','13:00','20:00'] for 3x daily; the app reminds the athlete at these times"},
          "startDate":{"type":"string","description":"yyyy-MM-dd, default today"},
          "endDate":{"type":"string","description":"yyyy-MM-dd until when (inclusive); omit only for permanent habits"},
          "reason":{"type":"string","description":"Why, max 200 characters (e.g. injury, what the physio said)"},
          "steps":{"type":"array","minItems":1,"maxItems":10,"items":{"type":"object","required":["name"],"properties":{
            "name":{"type":"string","description":"max 60 characters"},"dose":{"type":"string","description":"e.g. '2 x 30 s per side', max 40 characters"},
            "exerciseId":{"type":"integer","description":"Optional catalog exercise"}}}},
          "replacesId":{"type":"string","description":"id of an existing routine to change or end"}}}
        """));

    public static readonly AiTool ProposeSessionTool = new(ProposeSession,
        "Schedule a single session on a date (e.g. a speed session on a free Saturday, a recovery or rehab session, a make-up session) - " +
        "or, with replacesPlanDay=true on a plan training day, a one-off REPLACEMENT of that day's plan workout (changed exercises, lighter version, swap because of pain). " +
        "The athlete sees a card and adds it with one tap; on that day the app offers to start it with your targets (a replacement is shown instead of the plan day). " +
        "RULES: never on a match day. Prefer free days from <calendar>. On a plan training day: replacesPlanDay=true when it is the same slot changed for that date " +
        "(NOT a double day - the plan itself stays unchanged); without it, it is an extra session next to the plan day (double day) - only when the athlete wants two sessions. " +
        "To show the plan day itself there is nothing to do: the app already shows it on its weekday. " +
        "Avoid hard sessions the day before a match. To move, change or cancel an existing session send its id as replacesId (status 'skipped' cancels it).",
        Schema("""
        {"type":"object","required":["date","title","category","exercises","reason"],"properties":{
          "date":{"type":"string","description":"yyyy-MM-dd"},
          "title":{"type":"string","description":"max 40 characters, in the athlete's language"},
          "category":{"type":"string","enum":["Gym","Football"]},
          "notes":{"type":"string","description":"Optional coaching notes, max 200 characters"},
          "reason":{"type":"string","description":"Why this session, max 200 characters"},
          "status":{"type":"string","enum":["planned","skipped"],"description":"skipped = cancel an existing session"},
          "replacesId":{"type":"string","description":"id of an existing planned session (see <calendar>)"},
          "replacesPlanDay":{"type":"boolean","description":"true = replaces the plan workout of that training day for this date only (no double day)"},
          "exercises":{"type":"array","minItems":1,"maxItems":12,"items":{"type":"object","required":["exerciseId","sets"],"properties":{
            "exerciseId":{"type":"integer"},"sets":{"type":"integer"},"repsMin":{"type":"integer"},"repsMax":{"type":"integer"},
            "weight":{"type":"number","description":"kg"},"distance":{"type":"number","description":"meters"},"time":{"type":"number","description":"seconds"},
            "targetRpe":{"type":"number"},"note":{"type":"string","description":"max 80 characters"}}}}}}
        """));

    public static readonly AiTool CreateExerciseTool = new(CreateExercise,
        "Add a NEW exercise to the athlete's catalog when nothing in it fits the session you want to propose. ALWAYS search_exercises first " +
        "(catalog names are English - search with English terms and synonyms). Only established exercises from coaching practice " +
        "(e.g. 'Copenhagen Plank', 'Single-Leg RDL', 'A-Skip', 'Pallof Press') - never invent movements, never variants that only differ in weight or reps. " +
        $"Max {MaxCoachExercisesPerAnswer} per answer. It is saved immediately as the athlete's own exercise (the athlete sees a note and can undo it). " +
        "Near-duplicates are refused and the existing exercise is returned instead. Use the returned id right away in your proposals.",
        Schema("""
        {"type":"object","required":["name","category","muscleGroup","tracking","description"],"properties":{
          "name":{"type":"string","description":"Common English name, 2-60 characters, Title Case"},
          "category":{"type":"string","enum":["Gym","Football"]},
          "muscleGroup":{"type":"string","enum":["Legs","Back","Chest","Shoulders","Arms","Core","Mobility","Explosive","Agility","Cardio","Other"]},
          "tracking":{"type":"string","enum":["WeightReps","DistanceTime","Duration","Cardio"],"description":"WeightReps also for bodyweight (0 kg)"},
          "perSide":{"type":"boolean","description":"Unilateral: values count per side"},
          "description":{"type":"string","description":"How to do it in the athlete's language: setup, 2-3 key technique cues, common mistake. 40-400 characters."}}}
        """));

    public static readonly IReadOnlyList<AiTool> DataTools = new[] { Programs, ExerciseHistory, PersonalRecords, TrainingSummary, LoadMetrics, WellnessTrend, MatchStats, SearchExercises };
    public static readonly IReadOnlyList<AiTool> ChatTools = DataTools.Concat(new[] { ProposeProgramTool, ProposeProgramUpdateTool, ProposeGoalTool, ProposeScheduleTool, ProposeRoutineTool, ProposeSessionTool, CreateExerciseTool, RememberTool, ForgetMemoryTool }).ToList();

    /// <summary>Im Training: zusätzlich die laufende Einheit ändern.</summary>
    public static readonly IReadOnlyList<AiTool> LiveWorkoutTools = ChatTools.Append(ProposeWorkoutChangeTool).ToList();

    // ---------- Ausführung ----------

    /// <summary>Führt ein Werkzeug aus. Vorschläge landen in <paramref name="actions"/> (für die Karten im Client).</summary>
    public async Task<string> ExecuteAsync(int userId, AiToolUse use, List<JsonObject> actions, CancellationToken ct)
    {
        try
        {
            object result = use.Name switch
            {
                "get_programs" => await ProgramsAsync(userId, Int(use.Input, "programId"), ct),
                "get_load_metrics" => await LoadMetricsAsync(userId, Clamp(Int(use.Input, "days"), 28, 84, 42), ct),
                ProposeProgramUpdate => await ProgramUpdateActionAsync(userId, use.Input, actions, ct),
                "get_exercise_history" => await HistoryAsync(userId, Str(use.Input, "exercise") ?? string.Empty, Clamp(Int(use.Input, "weeks"), 1, 52, 12), ct),
                "get_personal_records" => await RecordsAsync(userId, Clamp(Int(use.Input, "limit"), 1, 30, 15), ct),
                "get_training_summary" => await SummaryAsync(userId, Clamp(Int(use.Input, "weeks"), 1, 26, 8), ct),
                "get_wellness_trend" => await WellnessAsync(userId, Clamp(Int(use.Input, "days"), 7, 90, 28), ct),
                "get_match_stats" => await MatchesAsync(userId, Clamp(Int(use.Input, "weeks"), 1, 52, 26), ct),
                "search_exercises" => await SearchAsync(userId, Str(use.Input, "query") ?? string.Empty, Clamp(Int(use.Input, "limit"), 1, 25, 15), ct),
                ProposeProgram => await ProgramActionAsync(userId, use.Input, 7, actions, ct),
                ProposeGoal => await GoalActionAsync(userId, use.Input, actions, ct),
                ProposeSchedule => ScheduleAction(use.Input, actions),
                ProposeWorkoutChange => await WorkoutChangeActionAsync(userId, use.Input, actions, ct),
                ProposeRoutine => await RoutineActionAsync(userId, use.Input, actions, ct),
                ProposeSession => await SessionActionAsync(userId, use.Input, actions, ct),
                CreateExercise => await CreateExerciseAsync(userId, use.Input, ct),
                Remember => await RememberAsync(userId, use.Input, ct),
                ForgetMemory => await ForgetAsync(userId, Int(use.Input, "id"), ct),
                _ => new { error = $"Unknown tool {use.Name}" },
            };
            var json = JsonSerializer.Serialize(result, JsonOpts);
            return json.Length <= MaxResultChars ? json : json[..MaxResultChars] + " ... (truncated)";
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            return JsonSerializer.Serialize(new { error = "Tool failed: " + e.Message }, JsonOpts);
        }
    }

    // ---------- Routinen ----------

    private static readonly string[] DayCodes = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    /// <summary>Wochentag als Bit (Montag = Bit 0).</summary>
    public static int DayBit(DateOnly d) => 1 << (((int)d.DayOfWeek + 6) % 7);

    private static string DaysText(int mask) => mask == 127 ? "daily" : string.Join(",", Enumerable.Range(0, 7).Where(i => (mask & (1 << i)) != 0).Select(i => DayCodes[i]));

    /// <summary>Routinen und Kalender für den Prompt (immer zusammen gebraucht).</summary>
    public async Task<PlanningPrompt> PlanningPromptAsync(int userId, CancellationToken ct) =>
        new(await RoutinesPromptAsync(userId, ct), await CalendarPromptAsync(userId, ct), await PerformancePromptAsync(userId, ct));

    /// <summary>
    /// Leistungstests (letzter Wert je Test mit Vorwert) und Körper (Gewicht, Eiweiß, Schlaf/Ruhepuls/HRV aus Apple Health)
    /// - Block im Prompt.
    /// </summary>
    public async Task<string> PerformancePromptAsync(int userId, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(Now);
        var tests = await db.FitnessTests.AsNoTracking().Where(t => t.UserId == userId).OrderBy(t => t.Day).ToListAsync(ct);
        var days = await db.DailyLogs.AsNoTracking().Where(d => d.UserId == userId && d.Day >= today.AddDays(-28)).OrderBy(d => d.Day).ToListAsync(ct);
        var sb = new System.Text.StringBuilder();
        if (tests.Count == 0) sb.Append("Fitness tests: none yet (suggest a test day: 10/30 m sprint, CMJ, 5-10-5, Yo-Yo IR1 or 30-15 IFT).\n");
        else
        {
            var last = tests.Max(t => t.Day);
            sb.Append("Fitness tests (last test day ").Append(last.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Append(", ").Append(today.DayNumber - last.DayNumber).Append(" days ago; retest every 6-8 weeks):\n");
            foreach (var g in tests.GroupBy(t => t.Test))
            {
                var list = g.OrderBy(t => t.Day).ToList();
                var cur = list[^1];
                sb.Append("- ").Append(TestName(g.Key)).Append(": ").Append(cur.Value.ToString(CultureInfo.InvariantCulture)).Append(' ').Append(TestUnit(g.Key))
                  .Append(" (").Append(cur.Day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Append(')');
                if (list.Count > 1) sb.Append(", previous ").Append(list[^2].Value.ToString(CultureInfo.InvariantCulture)).Append(" (").Append(list[^2].Day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Append(')');
                sb.Append('\n');
            }
        }
        var weights = days.Where(d => d.WeightKg != null).ToList();
        if (weights.Count > 0) sb.Append("Body weight: latest ").Append(weights[^1].WeightKg!.Value.ToString(CultureInfo.InvariantCulture)).Append(" kg (")
            .Append(weights[^1].Day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Append(')').Append(weights.Count > 1 ? $", 28 days ago {weights[0].WeightKg!.Value.ToString(CultureInfo.InvariantCulture)} kg" : "").Append('\n');
        var week = days.Where(d => d.Day > today.AddDays(-7)).ToList();
        // Eiweiß: Einzeleinträge plus der Tageswert älterer App-Versionen
        var entries = await db.ProteinEntries.AsNoTracking().Where(p => p.UserId == userId && p.Day > today.AddDays(-7))
            .GroupBy(p => p.Day).Select(g => new { Day = g.Key, Grams = g.Sum(p => p.Grams) }).ToListAsync(ct);
        var protein = week.Where(d => d.ProteinG != null).Select(d => (d.Day, Grams: d.ProteinG!.Value)).Concat(entries.Select(p => (p.Day, p.Grams)))
            .GroupBy(p => p.Day).Select(g => (double)g.Sum(p => p.Grams)).ToList();
        string Avg(Func<DailyLog, double?> f, string unit, int decimals = 0)
        {
            var v = week.Select(f).Where(x => x != null).Select(x => x!.Value).ToList();
            return v.Count == 0 ? "n/a" : $"{Math.Round(v.Average(), decimals).ToString(CultureInfo.InvariantCulture)} {unit} ({v.Count} days)";
        }
        if (week.Count > 0 || protein.Count > 0)
            sb.Append("Last 7 days avg: protein ").Append(protein.Count == 0 ? "n/a" : $"{Math.Round(protein.Average()).ToString(CultureInfo.InvariantCulture)} g ({protein.Count} days)").Append(", sleep ").Append(Avg(d => d.SleepMinutes / 60.0, "h", 1))
              .Append(", resting HR ").Append(Avg(d => d.RestingHr, "bpm")).Append(", HRV ").Append(Avg(d => d.Hrv, "ms")).Append('\n');
        return sb.Length == 0 ? "(none)" : sb.ToString().TrimEnd();
    }

    private static string TestName(string id) => id switch
    {
        "sprint10" => "10 m sprint", "sprint30" => "30 m sprint", "cmj" => "Countermovement jump", "agility" => "5-10-5 agility",
        "yoyo" => "Yo-Yo IR1", "ift" => "30-15 IFT", _ => id,
    };
    private static string TestUnit(string id) => id switch { "cmj" => "cm", "yoyo" => "m", "ift" => "km/h", _ => "s" };

    /// <summary>Laufende und kürzlich beendete Routinen mit Erfüllung der letzten 14 Tage - Block im Prompt.</summary>
    public async Task<string> RoutinesPromptAsync(int userId, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(Now);
        var list = await db.Routines.AsNoTracking().Where(r => r.UserId == userId && (r.EndDate == null || r.EndDate >= today.AddDays(-14)))
            .OrderBy(r => r.StartDate).Take(RoutineEndpoints.MaxRoutines).ToListAsync(ct);
        if (list.Count == 0) return "(none)";
        var sb = new System.Text.StringBuilder();
        foreach (var r in list)
        {
            var from = r.StartDate > today.AddDays(-13) ? r.StartDate : today.AddDays(-13);
            var to = r.EndDate is { } e && e < today ? e : today;
            var due = 0;
            for (var d = from; d <= to; d = d.AddDays(1)) if ((r.Days & DayBit(d)) != 0) due++;
            // Ein Tag zählt als erledigt, wenn alle Durchgänge abgehakt sind (z. B. 3 von 3)
            var perDay = r.DoneDates.GroupBy(d => d).ToDictionary(g => g.Key, g => g.Count());
            var done = perDay.Count(kv => kv.Key >= from && kv.Key <= to && (r.Days & DayBit(kv.Key)) != 0 && kv.Value >= r.TimesPerDay);
            var todayCount = perDay.GetValueOrDefault(today);
            var state = r.StartDate > today ? "upcoming" : r.EndDate is { } end && end < today ? "ended" : "active";
            sb.Append("- id ").Append(r.ClientId).Append(" | ").Append(r.Title).Append(" | ").Append(r.Kind).Append(" | ").Append(state)
              .Append(" | ").Append(DaysText(r.Days)).Append(" | ").Append(r.StartDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))
              .Append(" -> ").Append(r.EndDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) ?? "open")
              .Append(" | done ").Append(done).Append('/').Append(due).Append(" scheduled days in the last 14")
              .Append(r.TimesPerDay > 1 ? $" | {r.TimesPerDay}x per day, today {todayCount}/{r.TimesPerDay}" : todayCount > 0 ? " | done today" : string.Empty)
              .Append(r.Times is { Count: > 0 } ? $" | at {string.Join(", ", r.Times)}" : string.Empty)
              .Append(PainText(r.Pain, today))
              .Append(" | by ").Append(r.Source);
            if (r.Reason is { } why) sb.Append(" | reason: ").Append(why);
            sb.Append(" | steps: ").Append(string.Join("; ", r.Steps.Select(s => s.Dose is null ? s.Name : $"{s.Name} ({s.Dose})"))).Append('\n');
        }
        return sb.ToString().TrimEnd();
    }

    /// <summary>Schmerz der letzten 14 Tage für den Prompt: Werte alt -> neu, letzter Wert und Tendenz (Wochenmittel).</summary>
    public static string PainText(IReadOnlyList<RoutinePain>? pain, DateOnly today)
    {
        var recent = (pain ?? []).Where(p => p.Day > today.AddDays(-14) && p.Day <= today).OrderBy(p => p.Day).ToList();
        if (recent.Count == 0) return string.Empty;
        var last = recent[^1];
        var thisWeek = recent.Where(p => p.Day > today.AddDays(-7)).Select(p => (double)p.Level).ToList();
        var lastWeek = recent.Where(p => p.Day <= today.AddDays(-7)).Select(p => (double)p.Level).ToList();
        var trend = thisWeek.Count > 0 && lastWeek.Count > 0
            ? (thisWeek.Average() - lastWeek.Average()) switch { <= -1 => "falling", >= 1 => "rising", _ => "stable" }
            : "n/a";
        var days = (today.DayNumber - last.Day.DayNumber) switch { 0 => "today", 1 => "yesterday", var n => $"{n} days ago" };
        return $" | pain 0-10 last 14 days (old->new): {string.Join(",", recent.Select(p => p.Level))}; latest {last.Level}/10 {days}; trend {trend}";
    }

    /// <summary>Routine vorschlagen oder ändern: Karte im Client, gespeichert erst nach Bestätigung (PUT /api/routines/{id}).</summary>
    private async Task<object> RoutineActionAsync(int userId, JsonElement input, List<JsonObject> actions, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(Now);
        var kind = Str(input, "kind") is { } k && RoutineInput.Kinds.Contains(k) ? k : "other";
        var title = Clip(Str(input, "title"), 40);
        if (title.Length == 0) return new { error = "title is required." };

        var days = input.TryGetProperty("days", out var dEl) && dEl.ValueKind == JsonValueKind.Array
            ? dEl.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt32()).Where(x => x is >= 0 and <= 6).Aggregate(0, (m, x) => m | (1 << x))
            : 0;
        if (days == 0) days = 127;

        static DateOnly? Date(string? s) => DateOnly.TryParseExact(s ?? string.Empty, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;
        var start = Date(Str(input, "startDate")) is { } sd && sd >= today.AddDays(-7) && sd <= today.AddDays(60) ? sd : today;
        var end = Date(Str(input, "endDate"));
        if (end is { } e && (e < start || e > start.AddYears(1))) return new { error = "endDate must be after startDate and within one year." };

        var replaces = Str(input, "replacesId");
        Routine? existing = null;
        if (replaces is not null)
        {
            existing = await db.Routines.AsNoTracking().FirstOrDefaultAsync(r => r.UserId == userId && r.ClientId == replaces, ct);
            if (existing is null) return new { error = $"Routine {replaces} not found. Use an id from <routines>." };
            if (Date(Str(input, "startDate")) is null) start = existing.StartDate; // Änderung: Beginn bleibt
            if (end is { } e2 && e2 < start) return new { error = "endDate must not be before the routine's start." };
        }

        if (!input.TryGetProperty("steps", out var stepsEl) || stepsEl.ValueKind != JsonValueKind.Array) return new { error = "steps are required." };
        var ids = stepsEl.EnumerateArray().Select(x => Int(x, "exerciseId")).Where(x => x is not null).Select(x => x!.Value).Distinct().ToList();
        var catalog = ids.Count == 0 ? new Dictionary<int, string>()
            : await db.Exercises.AsNoTracking().VisibleTo(userId).Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name, ct);
        var steps = new JsonArray();
        foreach (var x in stepsEl.EnumerateArray())
        {
            if (steps.Count >= 10 || x.ValueKind != JsonValueKind.Object) break;
            var exId = Int(x, "exerciseId") is { } id && catalog.ContainsKey(id) ? id : (int?)null;
            var name = Clip(Str(x, "name"), 60);
            if (name.Length == 0 && exId is { } known) name = Clip(catalog[known], 60);
            if (name.Length == 0) continue;
            var step = new JsonObject { ["name"] = name };
            if (Clip(Str(x, "dose"), 40) is { Length: > 0 } dose) step["dose"] = dose;
            if (exId is not null) step["exerciseId"] = exId;
            steps.Add(step);
        }
        if (steps.Count == 0) return new { error = "At least one step with a name is required." };

        var timesPerDay = Math.Clamp(Int(input, "timesPerDay") ?? existing?.TimesPerDay ?? 1, 1, Routine.MaxTimesPerDay);
        // Uhrzeiten je Durchgang; ohne Angabe bleiben bei einer Änderung die bisherigen
        var times = input.TryGetProperty("times", out var tEl) && tEl.ValueKind == JsonValueKind.Array
            ? RoutineInput.NormalizeTimes(tEl.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!), timesPerDay)
            : RoutineInput.NormalizeTimes(existing?.Times, timesPerDay);

        actions.Add(new JsonObject
        {
            ["type"] = "routine",
            ["replacesId"] = existing?.ClientId,
            ["routine"] = new JsonObject
            {
                ["title"] = title, ["kind"] = kind, ["days"] = days, ["timesPerDay"] = timesPerDay,
                ["times"] = new JsonArray(times.Select(x => (JsonNode?)JsonValue.Create(x)).ToArray()),
                ["startDate"] = start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ["endDate"] = end?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                ["reason"] = Clip(Str(input, "reason"), 200) is { Length: > 0 } why ? why : null,
                ["steps"] = steps,
            },
        });
        return new { shown = true, note = existing is null ? "The athlete adds it with one tap. Say in one sentence why and until when." : "The athlete confirms the change with one tap." };
    }

    // ---------- Geplante Einheiten und Kalender ----------

    /// <summary>
    /// Die nächsten 3 Wochen für den Prompt: Trainings-/Spieltage des Plans, geplante Einzel-Einheiten, fällige Routinen;
    /// dazu Einheiten der letzten 14 Tage, die geplant waren (erledigt, ausgelassen oder verpasst).
    /// </summary>
    public async Task<string> CalendarPromptAsync(int userId, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(Now);
        var active = await db.Programs.AsNoTracking().Include(p => p.Days).FirstOrDefaultAsync(p => p.UserId == userId && p.IsActive, ct);
        var planned = await db.PlannedWorkouts.AsNoTracking().Where(p => p.UserId == userId && p.Date >= today.AddDays(-14) && p.Date <= today.AddDays(21))
            .OrderBy(p => p.Date).ToListAsync(ct);
        var routines = await db.Routines.AsNoTracking().Where(r => r.UserId == userId && r.StartDate <= today.AddDays(21) && (r.EndDate == null || r.EndDate >= today))
            .ToListAsync(ct);
        var sb = new System.Text.StringBuilder();
        sb.Append("Today: ").Append(today.ToString("yyyy-MM-dd ddd", CultureInfo.InvariantCulture)).Append('\n');
        sb.Append(active is null ? "No active plan.\n" : $"Plan '{active.Name}': training {DaysText(active.TrainingDays)}{(active.TrainingDays == 0 ? " (no fixed days)" : "")}, match {(active.MatchDays == 0 ? "none" : DaysText(active.MatchDays))}, team training {(active.TeamDays == 0 ? "none" : DaysText(active.TeamDays))}\n");
        foreach (var p in planned.Where(p => p.Date < today))
            sb.Append("- past ").Append(p.Date.ToString("yyyy-MM-dd ddd", CultureInfo.InvariantCulture)).Append(" | id ").Append(p.ClientId).Append(" | ").Append(p.Title)
              .Append(" | ").Append(p.Status == "planned" ? "missed" : p.Status).Append('\n');
        for (var d = today; d <= today.AddDays(20); d = d.AddDays(1))
        {
            var parts = new List<string>();
            var replacement = planned.FirstOrDefault(p => p.Date == d && p.ReplacesPlan && p.Status != "skipped");
            if (PlannedWorkoutRules.ConflictOn(d, active) is { } kind)
                parts.Add(kind == "match" ? "MATCH"
                    : $"plan training{(PlanWeekdays.DayFor(active, d) is { } pd ? $" day '{pd.Name}' (dayId {pd.Id})" : "")}{(replacement is null ? "" : $" - REPLACED this date by session id {replacement.ClientId}")}");
            if (active is not null && (active.TeamDays & DayBit(d)) != 0) parts.Add("TEAM training (club)");
            if (MatchDay.Label(d, active?.MatchDays ?? 0) is { } md && md != "MD") parts.Add($"{md} ({MatchDay.Focus(md)})");
            foreach (var p in planned.Where(p => p.Date == d && p.Status != "skipped"))
                parts.Add($"session id {p.ClientId} '{p.Title}' ({p.Category}, {p.Status}, by {p.Source}{(p.ReplacesPlan ? ", replaces plan day" : "")}): {string.Join(", ", p.Exercises.Select(x => $"#{x.ExerciseId} {x.Sets}x"))}");
            var due = routines.Where(r => r.StartDate <= d && (r.EndDate == null || r.EndDate >= d) && (r.Days & DayBit(d)) != 0).Select(r => r.Title).ToList();
            if (due.Count > 0) parts.Add("routines: " + string.Join(", ", due));
            sb.Append(d.ToString("yyyy-MM-dd ddd", CultureInfo.InvariantCulture)).Append(": ").Append(parts.Count == 0 ? "free" : string.Join(" | ", parts)).Append('\n');
        }
        return sb.ToString().TrimEnd();
    }

    /// <summary>Einzel-Einheit vorschlagen/verschieben/absagen: Karte im Client, gespeichert erst nach Bestätigung (PUT /api/planned/{id}).</summary>
    private async Task<object> SessionActionAsync(int userId, JsonElement input, List<JsonObject> actions, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(Now);
        if (!DateOnly.TryParseExact(Str(input, "date") ?? string.Empty, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
            return new { error = "date must be yyyy-MM-dd." };
        if (date < today || date > today.AddDays(120)) return new { error = "date must be between today and 120 days ahead." };
        var title = Clip(Str(input, "title"), 40);
        if (title.Length == 0) return new { error = "title is required." };
        var category = Str(input, "category") == "Football" ? "Football" : "Gym";
        var status = Str(input, "status") == "skipped" ? "skipped" : "planned";

        var replaces = Str(input, "replacesId");
        PlannedWorkout? existing = null;
        if (replaces is not null)
        {
            existing = await db.PlannedWorkouts.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId && p.ClientId == replaces, ct);
            if (existing is null) return new { error = $"Session {replaces} not found. Use an id from <calendar>." };
        }

        // Nie am Spieltag. Trainingstag = Doppeltag (erlaubt, der Coach soll ihn bewusst dosieren).
        // Ein Wochenplan-Vorschlag in derselben Antwort zählt schon (der Nutzer wendet ihn zuerst an).
        var active = await db.Programs.AsNoTracking().Include(p => p.Days).FirstOrDefaultAsync(p => p.UserId == userId && p.IsActive, ct);
        var proposed = actions.LastOrDefault(a => (string?)a["type"] == "schedule");
        var training = proposed is not null ? (int)proposed["trainingDays"]! : active?.TrainingDays ?? 0;
        var match = proposed is not null ? (int)proposed["matchDays"]! : active?.MatchDays ?? 0;
        var conflict = status == "planned" ? PlannedWorkoutRules.ConflictOn(date, training, match) : null;
        if (PlannedWorkoutRules.Blocks(conflict))
            return new
            {
                error = $"{date:yyyy-MM-dd} is a match day of the plan ({DaysText(match)}). No extra session on a match day: pick another day from <calendar>.",
            };
        var replacesPlanDay = input.TryGetProperty("replacesPlanDay", out var rp) && rp.ValueKind == JsonValueKind.True && status == "planned";
        if (replacesPlanDay && conflict != "training")
            return new { error = $"{date:yyyy-MM-dd} is not a plan training day - replacesPlanDay only works on training days. Leave it out for an extra session." };
        var doubleDay = conflict == "training" && !replacesPlanDay;
        var planDay = replacesPlanDay ? PlanWeekdays.DayFor(active, date) : null;

        if (!input.TryGetProperty("exercises", out var exEl) || exEl.ValueKind != JsonValueKind.Array) return new { error = "exercises are required." };
        var ids = exEl.EnumerateArray().Select(x => Int(x, "exerciseId")).Where(x => x is not null).Select(x => x!.Value).Distinct().ToList();
        var catalog = await db.Exercises.AsNoTracking().VisibleTo(userId).Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, ct);
        var list = new JsonArray();
        var unknown = new List<int>();
        foreach (var x in exEl.EnumerateArray())
        {
            if (list.Count >= 12 || x.ValueKind != JsonValueKind.Object) break;
            if (Int(x, "exerciseId") is not { } id || !catalog.TryGetValue(id, out var ex)) { if (Int(x, "exerciseId") is { } bad) unknown.Add(bad); continue; }
            var item = new JsonObject { ["exerciseId"] = id, ["exerciseName"] = ex.Name, ["sets"] = Math.Clamp(Int(x, "sets") ?? 3, 1, 10) };
            int? repsMin = Int(x, "repsMin") is { } rmin ? Math.Clamp(rmin, 1, 100) : null;
            int? repsMax = Int(x, "repsMax") is { } rmax ? Math.Clamp(rmax, 1, 100) : repsMin;
            if (repsMin is not null && repsMax < repsMin) repsMax = repsMin;
            if (repsMin is not null) { item["repsMin"] = repsMin; item["repsMax"] = repsMax; }
            if (Num(x, "weight") is { } w and > 0 and <= 500) item["weight"] = Math.Round(w * 4) / 4;
            if (Num(x, "distance") is { } dist and > 0 and <= 50_000) item["distance"] = Math.Round(dist);
            if (Num(x, "time") is { } sec and > 0 and <= 7200) item["time"] = Math.Round(sec);
            if (Num(x, "targetRpe") is { } rpe and >= 5 and <= 10) item["targetRpe"] = Math.Round(rpe * 2) / 2;
            if (Clip(Str(x, "note"), 80) is { Length: > 0 } note) item["note"] = note;
            list.Add(item);
        }
        if (list.Count == 0) return new { error = $"No valid catalog exercise{(unknown.Count > 0 ? $" (unknown ids: {string.Join(", ", unknown)})" : "")}. Use search_exercises." };

        actions.Add(new JsonObject
        {
            ["type"] = "session",
            ["replacesId"] = existing?.ClientId,
            ["session"] = new JsonObject
            {
                ["date"] = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), ["title"] = title, ["category"] = category, ["status"] = status,
                ["replacesPlan"] = replacesPlanDay,
                ["planDayName"] = planDay?.Name,
                ["notes"] = Clip(Str(input, "notes"), 200) is { Length: > 0 } n ? n : null,
                ["reason"] = Clip(Str(input, "reason"), 200) is { Length: > 0 } why ? why : null,
                ["exercises"] = list,
            },
        });
        return new
        {
            shown = true,
            card = "A card is now shown under your answer. Only now may you refer to it.",
            note = status == "skipped" ? "The athlete confirms the cancellation."
                : replacesPlanDay ? $"Replacement: on {date:yyyy-MM-dd} the app shows this session instead of the plan day{(planDay is null ? "" : $" '{planDay.Name}'")}. " +
                                    "Not a double day and the plan itself stays as it is. Say what changed compared to the plan day and why."
                : doubleDay ? "Double day: this date is also a plan training day. That is allowed - say it is a double day, keep the extra session short and complementary " +
                              "(different quality than the plan day, e.g. speed or prevention next to strength), say which to do first, and count both in the week's load."
                : "The athlete adds it with one tap. Mention the day and the focus in one sentence.",
        };
    }

    // ---------- Eigene Übungen des Coachs ----------

    private static readonly string[] CoachMuscleGroups = ["Legs", "Back", "Chest", "Shoulders", "Arms", "Core", "Mobility", "Explosive", "Agility", "Cardio", "Other"];

    /// <summary>Vergleichsschlüssel: nur Buchstaben/Ziffern, klein ("Single-Leg RDL" == "single leg rdl").</summary>
    internal static string NameKey(string name) => new(name.ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());

    /// <summary>
    /// Legt eine eigene Übung an, wenn der Katalog keine passende hat. Schutz gegen "Tüdeln": Pflicht-Beschreibung, feste Muskelgruppen,
    /// Dubletten-Abgleich (Name ohne Satzzeichen/Leerzeichen, auch "-s"-Plural), Limit pro Antwort und insgesamt.
    /// </summary>
    private async Task<object> CreateExerciseAsync(int userId, JsonElement input, CancellationToken ct)
    {
        if (ExercisesAdded.Count >= MaxCoachExercisesPerAnswer)
            return new { error = $"Limit reached: max {MaxCoachExercisesPerAnswer} new exercises per answer. Use catalog exercises for the rest." };

        var name = string.Join(' ', (Str(input, "name") ?? string.Empty).Split(' ', StringSplitOptions.RemoveEmptyEntries));
        var category = Str(input, "category");
        var muscle = Str(input, "muscleGroup");
        var description = Str(input, "description")?.Trim() ?? string.Empty;
        TrackingType? tracking = Enum.TryParse<TrackingType>(Str(input, "tracking"), out var t) && Enum.IsDefined(t) && !int.TryParse(Str(input, "tracking"), out _) ? t : null;
        var errors = new List<string>();
        if (name.Length is < 2 or > 60) errors.Add("name must be 2-60 characters");
        if (category is not ("Gym" or "Football")) errors.Add("category must be Gym or Football");
        if (muscle is null || !CoachMuscleGroups.Contains(muscle)) errors.Add("muscleGroup must be one of " + string.Join(", ", CoachMuscleGroups));
        if (tracking is null) errors.Add("tracking must be WeightReps, DistanceTime, Duration or Cardio");
        if (description.Length is < 40 or > 400) errors.Add("description must be 40-400 characters (setup, cues, common mistake)");
        if (errors.Count > 0) return new { error = "Not created: " + string.Join("; ", errors) + "." };

        var key = NameKey(name);
        var keys = new[] { key, key.EndsWith('s') ? key[..^1] : key + "s" };
        var visible = await db.Exercises.AsNoTracking().VisibleTo(userId).Select(e => new { e.Id, e.Name, e.TrackingType }).ToListAsync(ct);
        var same = visible.FirstOrDefault(e => keys.Contains(NameKey(e.Name)));
        if (same is not null)
            return new { exists = true, same.Id, same.Name, tracking = same.TrackingType.ToString(), note = "Already in the catalog - use this id, nothing was created." };

        var byCoach = await db.Exercises.CountAsync(e => e.UserId == userId && e.CreatedByCoach, ct);
        if (byCoach >= MaxCoachExercisesTotal)
            return new { error = $"The athlete already has {byCoach} coach-made exercises. Use existing ones (search_exercises)." };

        var perSide = input.TryGetProperty("perSide", out var ps) && ps.ValueKind == JsonValueKind.True;
        var exercise = new Exercise
        {
            Name = name, Category = category!, MuscleGroup = muscle, TrackingType = tracking!.Value,
            PerSide = perSide, Description = description, CreatedByCoach = true, UserId = userId,
        };
        db.Exercises.Add(exercise);
        await db.SaveChangesAsync(ct);
        ExercisesAdded.Add(ExerciseDto.From(exercise));
        return new
        {
            created = true, exercise.Id, exercise.Name, tracking = exercise.TrackingType.ToString(),
            note = "Saved to the athlete's catalog. Use this id in your proposal and mention in one short sentence that you added it.",
        };
    }

    // ---------- Gedächtnis ----------

    private async Task<object> RememberAsync(int userId, JsonElement input, CancellationToken ct)
    {
        var days = Int(input, "expiresInDays");
        DateTime? expires = days is { } d ? time.GetUtcNow().UtcDateTime.AddDays(Math.Clamp(d, 1, 365)) : null;
        var (change, error) = await memory.RememberAsync(userId, Str(input, "content"), Str(input, "category"), Int(input, "importance") ?? 2,
            expires, Int(input, "replacesId"), "ai", ct);
        if (change is null) return new { error };
        // Mehrfach in einer Antwort geändert: ein Hinweis pro Eintrag ("gemerkt" bleibt "gemerkt")
        var i = MemoryChanges.FindIndex(c => c.Id == change.Id);
        if (i >= 0) MemoryChanges[i] = change with { Action = MemoryChanges[i].Action == "saved" ? "saved" : change.Action };
        else MemoryChanges.Add(change);
        return new { ok = true, change.Id, change.Action };
    }

    private async Task<object> ForgetAsync(int userId, int? id, CancellationToken ct)
    {
        if (id is null) return new { error = "id is required." };
        var change = await memory.ForgetAsync(userId, id.Value, ct);
        if (change is null) return new { error = $"Memory #{id} not found." };
        MemoryChanges.RemoveAll(c => c.Id == change.Id);
        MemoryChanges.Add(change);
        return new { ok = true, change.Id, change.Action };
    }

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };

    private DateTime Now => time.GetUtcNow().UtcDateTime;
    private static string Day(DateTime d) => d.ToString("yyyy-MM-dd ddd", CultureInfo.InvariantCulture);
    private static double R(double v, int digits = 1) => Math.Round(v, digits);

    /// <summary>Epley-Schätzung (nur bis 12 Wdh. aussagekräftig).</summary>
    public static double? E1Rm(double? weight, int? reps) =>
        weight is > 0 && reps is >= 1 and <= 12 ? (reps == 1 ? weight.Value : weight.Value * (1 + reps.Value / 30.0)) : null;

    private static string SetText(WorkoutSet s) => SetText(s, s.Exercise);

    /// <summary>Satz kompakt für die KI: Kraft "80x5@8", unterstützt "assist 30kg x8", Ausdauer "20:00 6.2km L8 150W HR142", einseitig "/side".</summary>
    internal static string SetText(WorkoutSet s, Exercise? ex)
    {
        var side = ex?.PerSide == true ? "/side" : string.Empty;
        var rpe = s.Rpe is { } r ? $"@{R(r)}" : string.Empty;
        if (ex?.TrackingType == TrackingType.Cardio)
        {
            var parts = new List<string>();
            if (s.Time is { } t) parts.Add($"{(int)t / 60}:{(int)t % 60:00}min");
            if (s.Distance is > 0) parts.Add($"{R(s.Distance.Value / 1000, 2).ToString(CultureInfo.InvariantCulture)}km");
            if (s.Level is { } lv) parts.Add($"L{R(lv).ToString(CultureInfo.InvariantCulture)}");
            if (s.Power is { } w) parts.Add($"{w}W");
            if (s.Cadence is { } c) parts.Add($"{c}rpm");
            if (s.HeartRate is { } hr) parts.Add($"HR{hr}");
            if (s.Calories is { } kcal) parts.Add($"{kcal}kcal");
            return string.Join(" ", parts) + rpe;
        }
        if (s.Distance is { } d) return $"{R(d, 0)}m{(s.Time is { } t2 ? $" {R(t2, 2)}s" : string.Empty)}{side}";
        // Halten, auch mit Zusatzgewicht: "+10kg 40s"
        if (s.Reps is null && s.Time is { } hold) return $"{(s.Weight is > 0 ? $"+{R(s.Weight.Value, 2).ToString(CultureInfo.InvariantCulture)}kg " : "")}{R(hold, 0)}s{side}";
        var w2 = s.Weight is > 0 ? R(s.Weight.Value, 2).ToString(CultureInfo.InvariantCulture) : "BW";
        return ex?.IsAssisted == true
            ? $"assist {(s.Weight is > 0 ? w2 + "kg" : "none")} x{s.Reps}{side}{rpe}"
            : $"{w2}x{s.Reps}{side}{rpe}";
    }

    /// <summary>Notiz/Auslassung einer Übung für die KI ("skipped (pain): Schulter zwickt").</summary>
    internal static string? NoteText(WorkoutExerciseNote? n) =>
        n is null ? null
        : n.Skipped || n.Reason is not null || n.Note is not null
            ? $"{(n.Skipped ? $"skipped{(n.Reason is null ? "" : $" ({n.Reason})")}" : n.Reason ?? "note")}{(n.Note is null ? "" : $": {n.Note}")}{(n.Pain is { } p ? $", pain {p}/10" : "")}"
            : n.Pain is { } pain ? $"pain {pain}/10" : null;

    private IQueryable<Workout> Workouts(int userId, DateTime since) =>
        db.Workouts.AsNoTracking().Where(w => w.UserId == userId && w.Date >= since).Include(w => w.Sets).ThenInclude(s => s.Exercise).Include(w => w.ExerciseNotes);

    private async Task<Exercise?> ResolveAsync(int userId, string query, CancellationToken ct)
    {
        var visible = db.Exercises.AsNoTracking().VisibleTo(userId);
        if (int.TryParse(query.Trim().TrimStart('#'), out var id)) return await visible.FirstOrDefaultAsync(e => e.Id == id, ct);
        var q = query.Trim().ToLowerInvariant();
        if (q.Length < 2) return null;
        return await visible.FirstOrDefaultAsync(e => e.Name.ToLower() == q, ct)
            ?? await visible.Where(e => e.Name.ToLower().Contains(q)).OrderBy(e => e.Name.Length).FirstOrDefaultAsync(ct);
    }

    private async Task<object> HistoryAsync(int userId, string query, int weeks, CancellationToken ct)
    {
        var ex = await ResolveAsync(userId, query, ct);
        if (ex is null) return new { error = $"No exercise matches '{query}'. Use search_exercises first." };
        var since = Now.AddDays(-7 * weeks);
        var sessions = await Workouts(userId, since)
            .Where(w => w.Sets.Any(s => s.ExerciseId == ex.Id) || w.ExerciseNotes.Any(n => n.ExerciseId == ex.Id))
            .OrderByDescending(w => w.Date).Take(30).ToListAsync(ct);

        var rows = sessions.Select(w =>
        {
            var sets = w.Sets.Where(s => s.ExerciseId == ex.Id).OrderBy(s => s.SetNumber).ToList();
            var work = sets.Where(s => !s.IsWarmup).ToList();
            if (work.Count == 0) work = sets;
            // Unterstützte Maschine: kein 1RM (das Gewicht hilft), Fortschritt = weniger Hilfe bei gleichen Wdh.
            var best = ex.IsAssisted || work.Count == 0 ? (Set: (WorkoutSet?)null, E1: (double?)null)
                : work.Select(s => (Set: (WorkoutSet?)s, E1: E1Rm(s.Weight, s.Reps))).OrderByDescending(x => x.E1 ?? 0).First();
            var times = ex.TrackingType == TrackingType.Cardio ? new List<double>() : work.Where(s => s.Time is > 0 && s.Distance is > 0).Select(s => s.Time!.Value).ToList();
            var note = w.ExerciseNotes.FirstOrDefault(n => n.ExerciseId == ex.Id);
            return new
            {
                date = Day(w.Date),
                gym = w.Gym,
                sets = string.Join(", ", work.Select(SetText)),
                warmupSets = sets.Count - work.Count,
                e1rm = best.E1 is { } e ? R(e) : (double?)null,
                minAssistKg = ex.IsAssisted && work.Any(s => s.Weight is not null) ? R(work.Min(s => s.Weight ?? 0), 1) : (double?)null,
                tonnageKg = ex.IsAssisted ? null : work.Sum(s => (s.Weight ?? 0) * (s.Reps ?? 0) * (ex.PerSide ? 2 : 1)) is var t and > 0 ? R(t, 0) : (double?)null,
                bestTime = times.Count > 0 ? R(times.Min(), 2) : (double?)null,
                note = NoteText(note),
                sessionRpe = w.SessionRpe,
            };
        }).ToList();

        var withE1 = rows.Where(r => r.e1rm is not null).Reverse().ToList(); // alt -> neu
        object? trend = withE1.Count >= 2 ? new
        {
            firstE1rm = withE1[0].e1rm, firstDate = withE1[0].date,
            lastE1rm = withE1[^1].e1rm, lastDate = withE1[^1].date,
            changePercent = R((withE1[^1].e1rm!.Value / withE1[0].e1rm!.Value - 1) * 100),
            bestE1rm = withE1.Max(r => r.e1rm), sessionsSinceBest = withE1.Count - 1 - withE1.FindLastIndex(r => r.e1rm == withE1.Max(x => x.e1rm)),
        } : null;
        var timed = rows.Where(r => r.bestTime is not null).Reverse().ToList();
        object? speedTrend = timed.Count >= 2 ? new { firstBest = timed[0].bestTime, lastBest = timed[^1].bestTime, allTimeBest = timed.Min(r => r.bestTime) } : null;

        var hints = new List<string>();
        if (ex.IsAssisted) hints.Add("Assisted machine: the weight is ASSISTANCE - less kg = harder = progress. Compare minAssistKg at similar reps.");
        if (ex.PerSide) hints.Add("Unilateral: values are per side, both sides were trained.");
        if (rows.Select(r => r.gym).Where(g => g is not null).Distinct().Count() > 1)
            hints.Add("Several gyms: machines and stacks differ between gyms - compare weights only within the same gym.");
        return new { exercise = new { ex.Id, ex.Name, tracking = ex.TrackingType.ToString(), ex.MuscleGroup, assisted = ex.IsAssisted, perSide = ex.PerSide }, hints, weeks, sessionCount = rows.Count, trend, speedTrend, sessions = rows };
    }

    private async Task<object> RecordsAsync(int userId, int limit, CancellationToken ct)
    {
        var sets = await db.WorkoutSets.AsNoTracking()
            .Where(s => s.Workout.UserId == userId && !s.IsWarmup)
            .Select(s => new { s.ExerciseId, s.Exercise.Name, s.Exercise.TrackingType, s.Exercise.IsAssisted, s.Weight, s.Reps, s.Distance, s.Time, s.Workout.Date, s.Workout.Gym })
            .ToListAsync(ct);

        // Rekorde je Studio getrennt: Maschinen und Gewichte unterscheiden sich (Gym = null -> ohne Angabe)
        var strength = sets.Where(s => s.TrackingType == TrackingType.WeightReps && !s.IsAssisted && E1Rm(s.Weight, s.Reps) is not null)
            .GroupBy(s => (s.Name, s.Gym))
            .Select(g => g.OrderByDescending(s => E1Rm(s.Weight, s.Reps)).First())
            .OrderByDescending(s => s.Date).Take(limit)
            .Select(s => new { exercise = s.Name, gym = s.Gym, e1rm = R(E1Rm(s.Weight, s.Reps)!.Value), set = $"{s.Weight}x{s.Reps}", date = Day(s.Date) });
        var assisted = sets.Where(s => s.IsAssisted && s.Reps is > 0)
            .GroupBy(s => (s.Name, s.Gym))
            .Select(g => g.OrderBy(s => s.Weight ?? 0).ThenByDescending(s => s.Reps).First())
            .OrderByDescending(s => s.Date).Take(limit)
            .Select(s => new { exercise = s.Name, gym = s.Gym, leastAssistKg = s.Weight ?? 0, reps = s.Reps, date = Day(s.Date), note = "less assistance = better" });
        var speed = sets.Where(s => s.TrackingType == TrackingType.DistanceTime && s.Distance is > 0 && s.Time is > 0)
            .GroupBy(s => (s.Name, Distance: Math.Round(s.Distance!.Value)))
            .Select(g => g.OrderBy(s => s.Time).First())
            .OrderByDescending(s => s.Date).Take(limit)
            .Select(s => new { exercise = s.Name, distanceM = R(s.Distance!.Value, 0), bestTimeS = R(s.Time!.Value, 2), date = Day(s.Date) });
        var holds = sets.Where(s => s.TrackingType == TrackingType.Duration && s.Time is > 0)
            .GroupBy(s => (s.Name, Kg: s.Weight ?? 0)) // je Zusatzgewicht: 40 s mit 10 kg sind kein Rückschritt gegen 60 s ohne
            .Select(g => g.OrderByDescending(s => s.Time).First())
            .OrderByDescending(s => s.Date).Take(limit)
            .Select(s => new { exercise = s.Name, addedKg = s.Weight ?? 0, bestS = R(s.Time!.Value, 0), date = Day(s.Date) });
        return new { strength, assisted, speed, holds };
    }

    private async Task<object> SummaryAsync(int userId, int weeks, CancellationToken ct)
    {
        var today = Now.Date;
        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        var start = monday.AddDays(-7 * (weeks - 1));
        var list = await Workouts(userId, start).ToListAsync(ct);

        var perWeek = Enumerable.Range(0, weeks).Select(i =>
        {
            var from = start.AddDays(7 * i);
            var ws = list.Where(w => w.Date >= from && w.Date < from.AddDays(7)).ToList();
            var work = ws.SelectMany(w => w.Sets).Where(s => !s.IsWarmup).ToList();
            return new
            {
                week = from.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + (i == weeks - 1 ? " (current, incomplete)" : string.Empty),
                sessions = ws.Count,
                gym = ws.Count(w => w.WorkoutType == "Gym"),
                football = ws.Count(w => w.WorkoutType is "Football" or "Hybrid"),
                matches = ws.Count(w => w.WorkoutType == "Match"),
                teamTrainings = ws.Count(w => w.WorkoutType == "Team"),
                teamMinutes = ws.Where(w => w.WorkoutType == "Team").Sum(w => (w.DurationSeconds ?? 0) / 60),
                workSets = work.Count,
                tonnageKg = R(work.Where(s => !s.Exercise.IsAssisted && s.Exercise.TrackingType == TrackingType.WeightReps)
                    .Sum(s => (s.Weight ?? 0) * (s.Reps ?? 0) * (s.Exercise.PerSide ? 2 : 1)), 0),
                cardioMinutes = R(work.Where(s => s.Exercise.TrackingType == TrackingType.Cardio).Sum(s => s.Time ?? 0) / 60, 0),
                skippedExercises = ws.Sum(w => w.ExerciseNotes.Count(n => n.Skipped)),
                sprintReps = work.Count(s => s.Exercise.TrackingType == TrackingType.DistanceTime),
                loadAU = ws.Sum(w => (w.SessionRpe ?? 0) * (w.DurationSeconds ?? 0) / 60),
            };
        }).ToList();

        var fullWeeks = Math.Max(1, weeks - 1);
        var muscle = list.Where(w => w.Date < monday).SelectMany(w => w.Sets).Where(s => !s.IsWarmup && s.Exercise.MuscleGroup != null)
            .GroupBy(s => s.Exercise.MuscleGroup!)
            .ToDictionary(g => g.Key, g => R(g.Count() / (double)fullWeeks))
            .OrderByDescending(kv => kv.Value).ToDictionary(kv => kv.Key, kv => kv.Value);

        // Mannschaftstraining: die letzten Einheiten mit Schwerpunkt, Teilnahme und Selbsteinschätzung
        var team = list.Where(w => w.WorkoutType == "Team").OrderByDescending(w => w.Date).Take(8).Select(w => new
        {
            date = w.Date.ToString("yyyy-MM-dd ddd", CultureInfo.InvariantCulture), minutes = (w.DurationSeconds ?? 0) / 60, rpe = w.SessionRpe,
            loadAU = (w.SessionRpe ?? 0) * (w.DurationSeconds ?? 0) / 60, focus = w.TeamFocus, participation = w.Participation, howItWent = w.Quality, w.Notes,
        }).ToList();

        return new { weeks = perWeek, avgWorkSetsPerWeekByMuscle = muscle, totalSessions = list.Count, recentTeamTrainings = team };
    }

    private async Task<object> WellnessAsync(int userId, int days, CancellationToken ct)
    {
        var since = DateOnly.FromDateTime(Now.AddDays(-days));
        var entries = await db.Wellness.AsNoTracking().Where(w => w.UserId == userId && w.Date >= since).OrderByDescending(w => w.Date).ToListAsync(ct);
        if (entries.Count == 0) return new { days, count = 0 };
        double Avg(Func<WellnessEntry, double> f) => R(entries.Average(f));
        var hours = entries.Where(e => e.SleepHours is > 0).Select(e => e.SleepHours!.Value).ToList();
        return new
        {
            days, count = entries.Count,
            avg = new { sleep = Avg(e => e.Sleep), energy = Avg(e => e.Energy), soreness = Avg(e => e.Soreness), mood = Avg(e => e.Mood), sleepHours = hours.Count > 0 ? R(hours.Average()) : (double?)null },
            lowDays = entries.Count(e => (e.Sleep + e.Energy + e.Soreness + e.Mood) / 4.0 < 2.75),
            recent = entries.Take(10).Select(e => new { date = e.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), e.Sleep, e.Energy, e.Soreness, e.Mood, e.SleepHours, e.Note }),
        };
    }

    private async Task<object> MatchesAsync(int userId, int weeks, CancellationToken ct)
    {
        var since = Now.AddDays(-7 * weeks);
        var matches = await db.Workouts.AsNoTracking().Where(w => w.UserId == userId && w.WorkoutType == "Match" && w.Date >= since)
            .OrderByDescending(w => w.Date).Take(40)
            .Select(w => new { w.Date, w.DurationSeconds, w.Goals, w.Assists, w.Opponent, w.SessionRpe, w.Notes, w.Quality, w.Position, w.TeamGoals, w.OpponentGoals, w.WentWell, w.ToImprove, w.DistanceM, w.Sprints, w.MaxSpeedKmh })
            .ToListAsync(ct);
        return new
        {
            weeks, count = matches.Count,
            goals = matches.Sum(m => m.Goals ?? 0), assists = matches.Sum(m => m.Assists ?? 0),
            matches = matches.Select(m => new
            {
                date = Day(m.Date), minutes = m.DurationSeconds / 60, m.Goals, m.Assists, m.Opponent, m.SessionRpe, selfRating = m.Quality, m.Position,
                score = m.TeamGoals is null || m.OpponentGoals is null ? null : $"{m.TeamGoals}:{m.OpponentGoals}",
                m.WentWell, m.ToImprove, distanceM = m.DistanceM, m.Sprints, m.MaxSpeedKmh, notes = m.Notes is { Length: > 100 } n ? n[..100] : m.Notes,
            }),
        };
    }

    private async Task<object> SearchAsync(int userId, string query, int limit, CancellationToken ct)
    {
        var q = query.Trim().ToLowerInvariant();
        var found = await db.Exercises.AsNoTracking().VisibleTo(userId)
            .Where(e => e.Name.ToLower().Contains(q) || (e.MuscleGroup != null && e.MuscleGroup.ToLower().Contains(q)) || e.Category.ToLower() == q)
            .OrderBy(e => e.Name).Take(limit)
            .Select(e => new { e.Id, e.Name, e.Category, e.MuscleGroup, e.TrackingType })
            .ToListAsync(ct);
        return found.Select(e => new { e.Id, e.Name, e.Category, e.MuscleGroup, tracking = e.TrackingType.ToString() });
    }

    private async Task<object> ProgramsAsync(int userId, int? programId, CancellationToken ct)
    {
        var programs = await db.Programs.AsNoTracking().Where(p => p.UserId == userId)
            .Include(p => p.Days).ThenInclude(d => d.Exercises).ThenInclude(x => x.Exercise)
            .OrderByDescending(p => p.IsActive).ThenByDescending(p => p.CreatedAt)
            .ToListAsync(ct);
        if (programs.Count == 0) return new { programs = Array.Empty<object>(), note = "The athlete has no program yet." };

        var list = programs.Select(p => new { p.Id, p.Name, p.Goal, p.Weeks, active = p.IsActive, template = p.TemplateKey, days = p.Days.Count });
        var chosen = programId is { } id ? programs.FirstOrDefault(p => p.Id == id) : programs.FirstOrDefault(p => p.IsActive);
        if (chosen is null) return new { programs = list, note = programId is null ? "No active program." : $"Program {programId} not found." };

        var since = Now.AddDays(-28);
        var dayIds = chosen.Days.Select(d => d.Id).ToList();
        var done = await db.Workouts.AsNoTracking()
            .Where(w => w.UserId == userId && w.ProgramDayId != null && dayIds.Contains(w.ProgramDayId.Value))
            .Select(w => new { DayId = w.ProgramDayId!.Value, w.Date })
            .ToListAsync(ct);
        string Week(int bits) => string.Join(", ", Enumerable.Range(0, 7).Where(d => (bits & (1 << d)) != 0).Select(d => CultureInfo.InvariantCulture.DateTimeFormat.AbbreviatedDayNames[(d + 1) % 7]));
        var currentWeek = chosen.StartedAt is { } start ? Math.Min(chosen.Weeks, (int)((Now - start).TotalDays / 7) + 1) : (int?)null;

        static string Target(ProgramExercise x) =>
            x.Distance is { } d ? $"{x.Sets}x{R(d, 0)}m"
            : x.Time is { } t ? $"{x.Sets}x{R(t, 0)}s"
            : $"{x.Sets}x{x.RepsMin}{(x.RepsMax is { } mx && mx != x.RepsMin ? $"-{mx}" : string.Empty)}";

        return new
        {
            programs = list,
            details = new
            {
                chosen.Id, chosen.Name, chosen.Goal, chosen.Weeks, active = chosen.IsActive, template = chosen.TemplateKey,
                startedAt = chosen.StartedAt is { } s ? Day(s) : null, currentWeek, chosen.CycleWeeks, chosen.DeloadEvery,
                weekPlan = chosen.TrainingDays == 0 && chosen.MatchDays == 0 && chosen.TeamDays == 0 ? "not set" : $"training: {Week(chosen.TrainingDays)}; match: {Week(chosen.MatchDays)}; team training: {Week(chosen.TeamDays)}",
                days = chosen.Days.OrderBy(d => d.Position).Select(d => new
                {
                    dayId = d.Id, d.Name, d.Notes,
                    completedLast4Weeks = done.Count(w => w.DayId == d.Id && w.Date >= since),
                    lastDone = done.Where(w => w.DayId == d.Id).Select(w => (DateTime?)w.Date).Max() is { } last ? Day(last) : null,
                    exercises = d.Exercises.OrderBy(x => x.Position).Select(x => new
                    {
                        x.ExerciseId, name = x.Exercise.Name, tracking = x.Exercise.TrackingType.ToString(), muscle = x.Exercise.MuscleGroup,
                        target = Target(x), x.TargetRpe, x.RestSeconds, x.PercentOf1Rm, x.ProgressionStep, x.Note,
                        weekSteps = x.WeekSteps.Count == 0 ? null : string.Join("; ", x.WeekSteps.OrderBy(w => w.FromWeek).Select(w =>
                            $"from week {w.FromWeek}: {w.Sets?.ToString(CultureInfo.InvariantCulture) ?? "-"} sets{(w.RepsMin is { } rm ? $" x{rm}{(w.RepsMax is { } rx && rx != rm ? $"-{rx}" : string.Empty)}" : string.Empty)}{(w.PercentOf1Rm is { } pc ? $" @{pc}%" : string.Empty)}{(w.TargetRpe is { } tr ? $" RPE {tr}" : string.Empty)}")),
                    }),
                }),
            },
        };
    }

    /// <summary>Belastungssteuerung nach Foster (sRPE x Minuten) mit rollierendem und EWMA-Verhältnis (Williams et al. 2017).</summary>
    private async Task<object> LoadMetricsAsync(int userId, int days, CancellationToken ct)
    {
        var today = Now.Date;
        var start = today.AddDays(-(days + 27)); // Vorlauf für die chronische Last
        var sessions = await db.Workouts.AsNoTracking().Where(w => w.UserId == userId && w.Date >= start)
            .Select(w => new { w.Date, w.SessionRpe, w.DurationSeconds, w.WorkoutType }).ToListAsync(ct);
        var missingRpe = sessions.Count(w => w.SessionRpe is null || w.DurationSeconds is null);
        var total = (today - start).Days + 1;
        var daily = new double[total];
        foreach (var w in sessions)
        {
            var i = (w.Date.Date - start).Days;
            if (i >= 0 && i < total) daily[i] += (w.SessionRpe ?? 0) * (w.DurationSeconds ?? 0) / 60.0;
        }

        double Sum(int endIncl, int len) { double sum = 0; for (var i = Math.Max(0, endIncl - len + 1); i <= endIncl; i++) sum += daily[i]; return sum; }
        double aEw = 0, cEw = 0;
        const double la = 2.0 / (7 + 1), lc = 2.0 / (28 + 1);
        for (var i = 0; i < total; i++) { aEw = daily[i] * la + (1 - la) * aEw; cEw = daily[i] * lc + (1 - lc) * cEw; }
        var last = total - 1;
        var acute = Sum(last, 7);
        var chronicWeekly = Sum(last, 28) / 4;
        var week = Enumerable.Range(last - 6, 7).Select(i => daily[i]).ToArray();
        var mean = week.Average();
        var sd = Math.Sqrt(week.Select(x => (x - mean) * (x - mean)).Average());
        var monotony = sd > 0 ? mean / sd : (double?)null;

        var weeks = Enumerable.Range(0, days / 7).Select(k =>
        {
            var end = last - 7 * k;
            var load = Sum(end, 7);
            var prev = Sum(end - 7, 7);
            return new { weekEnding = Day(start.AddDays(end)), loadAU = R(load, 0), sessions = sessions.Count(w => (w.Date.Date - start).Days > end - 7 && (w.Date.Date - start).Days <= end), changePercent = prev > 0 ? R((load / prev - 1) * 100) : (double?)null };
        }).ToList();

        return new
        {
            unit = "AU = session RPE x minutes",
            acute7dAU = R(acute, 0), chronicWeeklyAvgAU = R(chronicWeekly, 0),
            acwrRolling = chronicWeekly > 0 ? R(acute / chronicWeekly, 2) : (double?)null,
            acwrEwma = cEw > 0 ? R(aEw / cEw, 2) : (double?)null,
            monotony7d = monotony is { } m ? R(m, 2) : (double?)null,
            strain7d = monotony is { } m2 ? R(acute * m2, 0) : (double?)null,
            sessionsWithoutRpeOrDuration = missingRpe,
            guide = "ACWR 0.8-1.3 sweet spot, >1.5 high risk; monotony >2 means too little variation; weekly increases above ~10-15% raise risk.",
            weeks,
            last14Days = Enumerable.Range(last - 13, 14).Select(i => new { day = Day(start.AddDays(i)), loadAU = R(daily[i], 0) }),
        };
    }

    /// <summary>Änderungen an einem bestehenden Programm vorschlagen (Diff-Karte im Client, angewendet per PUT /api/programs/{id}).</summary>
    private async Task<object> ProgramUpdateActionAsync(int userId, JsonElement input, List<JsonObject> actions, CancellationToken ct)
    {
        var id = Int(input, "programId");
        var program = await db.Programs.AsNoTracking().Where(p => p.UserId == userId && (id == null ? p.IsActive : p.Id == id))
            .Include(p => p.Days).ThenInclude(d => d.Exercises).FirstOrDefaultAsync(ct);
        if (program is null) return new { error = "Program not found. Call get_programs and use its id." };

        var (draft, _) = Sanitize(input, await CatalogAsync(userId, ct), 7, program);
        if (draft.Validate().HasErrors) return new { error = "The update is not valid (every day needs at least one catalog exercise). Fix and call again." };
        var changes = input.TryGetProperty("changes", out var ch) && ch.ValueKind == JsonValueKind.Array
            ? ch.EnumerateArray().Where(c => c.ValueKind == JsonValueKind.String).Select(c => Clip(c.GetString(), 200)).Where(c => c.Length > 0).Take(8).ToList()
            : new List<string>();
        actions.Add(new JsonObject
        {
            ["type"] = "programUpdate", ["programId"] = program.Id, ["programName"] = program.Name,
            ["program"] = JsonSerializer.SerializeToNode(draft, JsonOpts), ["changes"] = JsonSerializer.SerializeToNode(changes),
        });
        return new { shown = true, note = "The athlete sees a diff card and decides. Summarise the key changes and the reasoning; do not repeat every exercise." };
    }

    // ---------- Vorschläge (werden nur angezeigt, nie automatisch gespeichert) ----------

    /// <summary>
    /// Änderung an der laufenden Einheit: nur Katalog-Übungen, Werte in sinnvollen Grenzen. Der Client wendet sie lokal an
    /// (offline-first, die Einheit liegt noch nicht auf dem Server) - erst nach Tipp auf "Übernehmen".
    /// </summary>
    private async Task<object> WorkoutChangeActionAsync(int userId, JsonElement input, List<JsonObject> actions, CancellationToken ct)
    {
        if (!input.TryGetProperty("operations", out var opsEl) || opsEl.ValueKind != JsonValueKind.Array) return new { error = "operations is required." };
        var ids = new HashSet<int>();
        foreach (var o in opsEl.EnumerateArray())
        {
            if (o.ValueKind != JsonValueKind.Object) continue;
            if (Int(o, "exerciseId") is { } a) ids.Add(a);
            if (Int(o, "withExerciseId") is { } b) ids.Add(b);
        }
        var catalog = await db.Exercises.AsNoTracking().VisibleTo(userId).Where(e => ids.Contains(e.Id))
            .Select(e => new { e.Id, e.Name, e.TrackingType }).ToDictionaryAsync(e => e.Id, ct);

        var ops = new JsonArray();
        var rejected = new List<string>();
        foreach (var o in opsEl.EnumerateArray())
        {
            if (ops.Count >= MaxWorkoutOps || o.ValueKind != JsonValueKind.Object) break;
            var op = Str(o, "op");
            if (op is not ("add" or "replace" or "remove" or "adjust") || Int(o, "exerciseId") is not { } id || !catalog.TryGetValue(id, out var ex))
            {
                rejected.Add($"{op ?? "?"} #{Int(o, "exerciseId")}: unknown exercise id or op");
                continue;
            }
            var item = new JsonObject { ["op"] = op, ["exerciseId"] = id, ["name"] = ex.Name, ["trackingType"] = ex.TrackingType.ToString() };
            if (op == "replace")
            {
                if (Int(o, "withExerciseId") is not { } w || w == id || !catalog.TryGetValue(w, out var with))
                {
                    rejected.Add($"replace #{id}: withExerciseId must be another catalog exercise");
                    continue;
                }
                item["withExerciseId"] = w;
                item["withName"] = with.Name;
                item["trackingType"] = with.TrackingType.ToString();
            }
            if (op != "remove")
            {
                if (Int(o, "sets") is { } sets) item["sets"] = Math.Clamp(sets, 1, 10);
                if (Int(o, "reps") is { } reps) item["reps"] = Math.Clamp(reps, 1, 50);
                if (Num(o, "weight") is { } kg) item["weight"] = Math.Round(Math.Clamp(kg, 0, 500) * 4) / 4; // 0,25-kg-Schritte
                if (Num(o, "time") is { } s) item["time"] = Math.Round(Math.Clamp(s, 1, 7_200));
                if (Num(o, "distance") is { } m) item["distance"] = Math.Round(Math.Clamp(m, 1, 100_000));
                if (Num(o, "targetRpe") is { } r) item["targetRpe"] = Math.Clamp(Math.Round(r * 2) / 2, 5, 10);
            }
            if (Clip(Str(o, "note"), 120) is { Length: > 0 } note) item["note"] = note;
            ops.Add(item);
        }
        if (ops.Count == 0) return new { error = "No valid operation. " + string.Join("; ", rejected) };

        var changes = input.TryGetProperty("changes", out var ch) && ch.ValueKind == JsonValueKind.Array
            ? ch.EnumerateArray().Where(c => c.ValueKind == JsonValueKind.String).Select(c => Clip(c.GetString(), 200)).Where(c => c.Length > 0).Take(6).ToList()
            : new List<string>();
        actions.Add(new JsonObject { ["type"] = "workout", ["operations"] = ops, ["changes"] = JsonSerializer.SerializeToNode(changes) });
        return new { shown = true, applied = ops.Count, rejected, note = "The athlete applies it with one tap. Say in one or two sentences what changes and why." };
    }

    public async Task<IReadOnlyDictionary<int, TrackingType>> CatalogAsync(int userId, CancellationToken ct) =>
        await db.Exercises.AsNoTracking().VisibleTo(userId).ToDictionaryAsync(e => e.Id, e => e.TrackingType, ct);

    private async Task<object> ProgramActionAsync(int userId, JsonElement input, int maxDays, List<JsonObject> actions, CancellationToken ct)
    {
        var (program, summary) = Sanitize(input, await CatalogAsync(userId, ct), maxDays);
        if (program.Validate().HasErrors) return new { error = "The program is not valid (each day needs at least one catalog exercise). Fix and call again." };
        actions.Add(new JsonObject { ["type"] = "program", ["program"] = JsonSerializer.SerializeToNode(program, JsonOpts), ["summary"] = summary });
        return new { shown = true, note = "The athlete sees the program as a card and decides. Briefly explain it in your answer; do not repeat every exercise." };
    }

    private async Task<object> GoalActionAsync(int userId, JsonElement input, List<JsonObject> actions, CancellationToken ct)
    {
        var id = Int(input, "exerciseId");
        var ex = id is null ? null : await db.Exercises.AsNoTracking().VisibleTo(userId).FirstOrDefaultAsync(e => e.Id == id, ct);
        if (ex is null || ex.TrackingType != TrackingType.WeightReps) return new { error = "Goals need a weight x reps exercise from the catalog." };
        var weight = Num(input, "targetWeight");
        var reps = Int(input, "targetReps");
        if (weight is not (> 0 and <= 500) || reps is not (>= 1 and <= 12)) return new { error = "targetWeight must be 1-500 kg and targetReps 1-12." };
        string? date = DateOnly.TryParseExact(Str(input, "targetDate") ?? string.Empty, "yyyy-MM-dd", out var d) && d > DateOnly.FromDateTime(Now) ? d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
        actions.Add(new JsonObject
        {
            ["type"] = "goal", ["exerciseId"] = ex.Id, ["exerciseName"] = ex.Name,
            ["targetWeight"] = Math.Round(weight.Value * 4) / 4, ["targetReps"] = reps, ["targetDate"] = date, ["reason"] = Clip(Str(input, "reason"), 300),
        });
        return new { shown = true, note = "The athlete sees the goal as a card and decides." };
    }

    private static object ScheduleAction(JsonElement input, List<JsonObject> actions)
    {
        static int Mask(JsonElement o, string name) =>
            o.TryGetProperty(name, out var a) && a.ValueKind == JsonValueKind.Array
                ? a.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt32()).Where(x => x is >= 0 and <= 6).Aggregate(0, (m, x) => m | (1 << x))
                : 0;
        var training = Mask(input, "trainingDays");
        var match = Mask(input, "matchDays");
        if ((training & match) != 0) return new { error = "A day cannot be both a training and a match day." };
        var action = new JsonObject { ["type"] = "schedule", ["trainingDays"] = training, ["matchDays"] = match, ["reason"] = Clip(Str(input, "reason"), 300) };
        if (input.TryGetProperty("teamDays", out var t) && t.ValueKind == JsonValueKind.Array)
        {
            var team = Mask(input, "teamDays");
            if ((team & match) != 0) return new { error = "A team training day cannot be a match day." };
            action["teamDays"] = team;
        }
        actions.Add(action);
        return new { shown = true, note = "The athlete sees the week plan as a card and decides." };
    }

    // ---------- Absicherung eines Plan-Vorschlags ----------

    /// <summary>
    /// Macht aus einem KI-Vorschlag ein gültiges <see cref="ProgramInput"/>: unbekannte Übungen fliegen raus, Werte werden in
    /// sinnvolle Grenzen gebracht, fehlende Vorgaben passend zur Erfassungsart ergänzt. Der Nutzer sieht den Plan vor dem Speichern.
    /// </summary>
    public static (ProgramInput Program, string Summary) Sanitize(JsonElement json, IReadOnlyDictionary<int, TrackingType> exercises, int maxDays, TrainingProgram? existing = null)
    {
        var days = new List<ProgramDayInput>();
        var usedDayIds = new HashSet<int>();
        if (json.TryGetProperty("days", out var daysJson) && daysJson.ValueKind == JsonValueKind.Array)
            foreach (var d in daysJson.EnumerateArray().Take(Math.Clamp(maxDays, 1, ProgramInput.MaxDays)))
            {
                if (d.ValueKind != JsonValueKind.Object || !d.TryGetProperty("exercises", out var xs) || xs.ValueKind != JsonValueKind.Array) continue;
                // Bestehender Tag (nur aus genau diesem Programm, jeder höchstens einmal): Verlauf bleibt verknüpft
                var oldDay = existing is not null && Int(d, "dayId") is { } dayId && usedDayIds.Add(dayId) ? existing.Days.FirstOrDefault(x => x.Id == dayId) : null;
                var list = new List<ProgramExerciseInput>();
                foreach (var x in xs.EnumerateArray())
                {
                    if (list.Count >= ProgramInput.MaxExercisesPerDay || x.ValueKind != JsonValueKind.Object) break;
                    if (Int(x, "exerciseId") is not { } id || !exercises.TryGetValue(id, out var tracking)) continue;
                    if (list.Any(e => e.ExerciseId == id)) continue;
                    var sets = Math.Clamp(Int(x, "sets") ?? 3, 1, 10);
                    int? repsMin = null, repsMax = null;
                    double? distance = null, seconds = null;
                    switch (tracking)
                    {
                        case TrackingType.DistanceTime:
                            distance = Math.Clamp(Num(x, "distance") ?? 30, 5, 5_000);
                            break;
                        case TrackingType.Duration:
                            seconds = Math.Clamp(Num(x, "time") ?? 30, 5, 600);
                            break;
                        case TrackingType.Cardio:
                            seconds = Math.Clamp(Num(x, "time") ?? 600, 60, 7_200);
                            break;
                        default:
                            repsMin = Math.Clamp(Int(x, "repsMin") ?? Int(x, "repsMax") ?? 8, 1, 30);
                            repsMax = Math.Clamp(Int(x, "repsMax") ?? repsMin.Value, repsMin.Value, 30);
                            break;
                    }
                    var rpe = Num(x, "targetRpe") is { } r ? Math.Clamp(Math.Round(r * 2) / 2, 5, 10) : (double?)null;
                    var rest = Int(x, "restSeconds") is { } s ? Math.Clamp(s, 0, 600) : (int?)null;
                    var note = Clip(Str(x, "note"), 120);
                    // Gleiche Übung am selben Tag: Progression (Schritt, %1RM, Wochenstufen) aus dem Programm übernehmen
                    var old = oldDay?.Exercises.FirstOrDefault(e => e.ExerciseId == id);
                    list.Add(new ProgramExerciseInput(id, sets, repsMin, repsMax, distance, seconds, rpe, rest, old?.ProgressionStep, old?.PercentOf1Rm,
                        note.Length > 0 ? note : old?.Note, old is { WeekSteps.Count: > 0 } ? old.WeekSteps.Select(WeekStepDto.From).ToList() : null));
                }
                if (list.Count == 0) continue;
                var name = Clip(Str(d, "name"), 40);
                var notes = Clip(Str(d, "notes"), 200);
                days.Add(new ProgramDayInput(oldDay?.Id, name.Length > 0 ? name : oldDay?.Name ?? $"Day {days.Count + 1}", notes.Length > 0 ? notes : null, list));
            }

        var goal = Str(json, "goal") is { } g && ProgramInput.AllowedGoals.Contains(g) ? g : existing?.Goal ?? "General";
        var programName = Clip(Str(json, "name"), 60);
        if (programName.Length < 2) programName = existing?.Name ?? "AI plan";
        var weeks = Math.Clamp(Int(json, "weeks") ?? existing?.Weeks ?? 6, 1, 16);
        return (new ProgramInput(programName, goal, weeks, days, existing?.CycleWeeks, existing?.DeloadEvery), Clip(Str(json, "summary"), 600));
    }

    // ---------- JSON-Hilfen ----------

    public static string Clip(string? s, int max) { var t = (s ?? string.Empty).Trim(); return t.Length <= max ? t : t[..max].TrimEnd(); }
    public static int? Int(JsonElement o, string name) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? (int)Math.Round(d) : null;
    public static double? Num(JsonElement o, string name) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;
    public static string? Str(JsonElement o, string name) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static int Clamp(int? v, int min, int max, int fallback) => Math.Clamp(v ?? fallback, min, max);
}

/// <summary>Daten-Blöcke für den Prompt: Routinen, Kalender (mit MD-Tagen), Leistungstests und Körper.</summary>
public record PlanningPrompt(string Routines, string Calendar, string Performance);
