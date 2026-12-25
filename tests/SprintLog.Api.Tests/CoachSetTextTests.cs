using SprintLog.Api.Models;
using SprintLog.Api.Services;

namespace SprintLog.Api.Tests;

/// <summary>Satz als Text für den Coach (ohne Datenbank): Halten mit und ohne Zusatzgewicht.</summary>
public class CoachSetTextTests
{
    private static readonly Exercise Plank = new() { Name = "Plank", TrackingType = TrackingType.Duration };

    [Theory]
    [InlineData(null, 40, "40s")]
    [InlineData(0.0, 40, "40s")]
    [InlineData(10.0, 40, "+10kg 40s")]
    [InlineData(2.5, 60, "+2.5kg 60s")]
    public void Hold_keeps_its_time_and_the_added_weight(double? weight, int seconds, string expected) =>
        Assert.Equal(expected, AiTools.SetText(new WorkoutSet { Weight = weight, Time = seconds }, Plank));
}
