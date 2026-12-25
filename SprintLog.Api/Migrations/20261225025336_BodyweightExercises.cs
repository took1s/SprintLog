using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace SprintLog.Api.Migrations
{
    /// <inheritdoc />
    public partial class BodyweightExercises : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "Exercises",
                columns: new[] { "Id", "Category", "CreatedByCoach", "Description", "IsAssisted", "MuscleGroup", "Name", "PerSide", "TrackingType", "UserId" },
                values: new object[,]
                {
                    { 265, "Gym", false, null, false, "Core", "Sit-up", false, "WeightReps", null },
                    { 266, "Gym", false, null, false, "Chest", "Knee Push-ups", false, "WeightReps", null },
                    { 267, "Gym", false, null, false, "Core", "Reverse Crunch", false, "WeightReps", null },
                    { 268, "Gym", false, null, false, "Core", "Flutter Kicks", false, "Duration", null },
                    { 269, "Gym", false, null, false, "Core", "Heel Taps", false, "WeightReps", null },
                    { 270, "Gym", false, null, false, "Core", "Toe Touches", false, "WeightReps", null },
                    { 271, "Gym", false, null, false, "Core", "Seated Knee Tucks", false, "WeightReps", null },
                    { 272, "Gym", false, null, false, "Core", "L-Sit", false, "Duration", null },
                    { 273, "Gym", false, null, false, "Core", "Boat Hold", false, "Duration", null },
                    { 274, "Gym", false, null, false, "Core", "Dragon Flag", false, "WeightReps", null },
                    { 275, "Gym", false, null, false, "Core", "High Plank", false, "Duration", null },
                    { 276, "Gym", false, null, false, "Core", "Reverse Plank", false, "Duration", null },
                    { 277, "Gym", false, null, false, "Core", "Shoulder Taps", false, "WeightReps", null },
                    { 278, "Gym", false, null, false, "Core", "Up-Down Plank", false, "WeightReps", null },
                    { 279, "Gym", false, null, false, "Core", "Side Plank Hip Lifts", true, "WeightReps", null },
                    { 280, "Gym", false, null, false, "Core", "Bear Plank", false, "Duration", null },
                    { 281, "Gym", false, null, false, "Core", "Bear Crawl", false, "Duration", null },
                    { 282, "Gym", false, null, false, "Core", "Crab Walk", false, "Duration", null },
                    { 283, "Gym", false, null, false, "Core", "Inchworm", false, "WeightReps", null },
                    { 284, "Gym", false, null, false, "Chest", "Incline Push-ups", false, "WeightReps", null },
                    { 285, "Gym", false, null, false, "Chest", "Wall Push-ups", false, "WeightReps", null },
                    { 286, "Gym", false, null, false, "Shoulders", "Pike Push-ups", false, "WeightReps", null },
                    { 287, "Gym", false, null, false, "Explosive", "Clap Push-ups", false, "WeightReps", null },
                    { 288, "Gym", false, null, false, "Chest", "Hindu Push-ups", false, "WeightReps", null },
                    { 289, "Gym", false, null, false, "Chest", "Spiderman Push-ups", false, "WeightReps", null },
                    { 290, "Gym", false, null, false, "Shoulders", "Scapular Push-ups", false, "WeightReps", null },
                    { 291, "Gym", false, null, false, "Arms", "Bodyweight Triceps Extension", false, "WeightReps", null },
                    { 292, "Gym", false, null, false, "Shoulders", "Wall Handstand Hold", false, "Duration", null },
                    { 293, "Gym", false, null, false, "Core", "Hanging Knee Raises", false, "WeightReps", null },
                    { 294, "Gym", false, null, false, "Back", "Dead Hang", false, "Duration", null },
                    { 295, "Gym", false, null, false, "Back", "Scapular Pull-ups", false, "WeightReps", null },
                    { 296, "Gym", false, null, false, "Back", "Negative Pull-ups", false, "WeightReps", null },
                    { 297, "Gym", false, null, false, "Back", "Muscle-ups", false, "WeightReps", null },
                    { 298, "Gym", false, null, false, "Back", "Prone Y-T-W Raise", false, "WeightReps", null },
                    { 299, "Gym", false, null, false, "Back", "Swimmers", false, "Duration", null },
                    { 300, "Gym", false, null, false, "Legs", "Pistol Squats", true, "WeightReps", null },
                    { 301, "Gym", false, null, false, "Legs", "Curtsy Lunges", true, "WeightReps", null },
                    { 302, "Gym", false, null, false, "Explosive", "Jumping Lunges", false, "WeightReps", null },
                    { 303, "Gym", false, null, false, "Legs", "Cossack Squats", false, "WeightReps", null },
                    { 304, "Gym", false, null, false, "Legs", "Sumo Squats", false, "WeightReps", null },
                    { 305, "Football", false, null, false, "Mobility", "Deep Squat Hold", false, "Duration", null },
                    { 306, "Gym", false, null, false, "Legs", "Step-Downs", true, "WeightReps", null },
                    { 307, "Gym", false, null, false, "Legs", "Donkey Kicks", true, "WeightReps", null },
                    { 308, "Gym", false, null, false, "Legs", "Fire Hydrants", true, "WeightReps", null },
                    { 309, "Gym", false, null, false, "Legs", "Clamshells", true, "WeightReps", null },
                    { 310, "Gym", false, null, false, "Legs", "Side-Lying Leg Raises", true, "WeightReps", null },
                    { 311, "Gym", false, null, false, "Legs", "Glute Bridge March", false, "WeightReps", null },
                    { 312, "Gym", false, null, false, "Legs", "Feet-Elevated Glute Bridge", false, "WeightReps", null },
                    { 313, "Gym", false, null, false, "Legs", "Sliding Leg Curl", false, "WeightReps", null },
                    { 314, "Gym", false, null, false, "Explosive", "Tuck Jumps", false, "WeightReps", null },
                    { 315, "Gym", false, null, false, "Explosive", "Star Jumps", false, "WeightReps", null },
                    { 316, "Football", false, null, false, "Agility", "Lateral Line Hops", false, "Duration", null },
                    { 317, "Gym", false, null, false, "Cardio", "High Knees", false, "Duration", null },
                    { 318, "Gym", false, null, false, "Cardio", "Butt Kicks", false, "Duration", null },
                    { 319, "Gym", false, null, false, "Cardio", "Shadow Boxing", false, "Duration", null },
                    { 320, "Football", false, null, false, "Mobility", "Downward Dog", false, "Duration", null },
                    { 321, "Football", false, null, false, "Mobility", "Cobra Stretch", false, "Duration", null },
                    { 322, "Football", false, null, false, "Mobility", "Child's Pose", false, "Duration", null },
                    { 323, "Football", false, null, false, "Mobility", "Pigeon Stretch", false, "Duration", null },
                    { 324, "Football", false, null, false, "Mobility", "Standing Quad Stretch", false, "Duration", null },
                    { 325, "Football", false, null, false, "Mobility", "Wall Calf Stretch", false, "Duration", null },
                    { 326, "Football", false, null, false, "Mobility", "Butterfly Stretch", false, "Duration", null },
                    { 327, "Football", false, null, false, "Mobility", "Arm Circles", false, "Duration", null }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 265);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 266);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 267);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 268);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 269);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 270);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 271);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 272);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 273);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 274);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 275);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 276);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 277);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 278);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 279);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 280);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 281);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 282);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 283);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 284);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 285);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 286);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 287);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 288);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 289);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 290);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 291);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 292);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 293);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 294);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 295);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 296);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 297);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 298);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 299);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 300);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 301);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 302);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 303);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 304);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 305);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 306);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 307);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 308);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 309);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 310);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 311);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 312);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 313);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 314);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 315);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 316);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 317);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 318);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 319);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 320);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 321);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 322);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 323);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 324);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 325);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 326);

            migrationBuilder.DeleteData(
                table: "Exercises",
                keyColumn: "Id",
                keyValue: 327);
        }
    }
}
