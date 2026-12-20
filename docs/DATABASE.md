# Notion database design

Sixteen databases on one private Notion page. Database ids are configuration for the Worker and are never committed.

The Worker finds properties by name, so renaming one in Notion breaks the website.

## Databases

| Database | One row is | Links to |
|---|---|---|
| User Profile | The owner's settings | |
| Nutrition Goals | A set of daily targets, from a date | User Profile, Daily Activity |
| Food Database | A food, per 100 g or 100 ml | |
| Daily Food Log | One item eaten | Daily Activity, Food, Saved Meal, Recipe |
| Saved Meals | A reusable meal | Foods |
| Recipes | A recipe, with whole-batch totals | Foods |
| Workout Programs | A training day, such as Push A | Exercises |
| Exercises | One exercise variation | Equipment |
| Equipment | One piece of equipment | |
| Workout Sessions | One workout | Workout Programs, Daily Activity |
| Workout Sets | One set | Workout Sessions, Exercises, Equipment |
| Body Measurements | One measurement day | |
| WHOOP Recovery | One WHOOP cycle | Daily Activity, Sleep Records |
| Sleep Records | One sleep | Daily Activity |
| Daily Activity | One Kuwait calendar day | Nutrition Goals |
| Achievements | One achievement earned | Exercises, Equipment, Workout Sessions |

## Calculated in Notion

| Where | Value | Rule |
|---|---|---|
| Daily Activity | Eaten, target and remaining calories, protein, carbs and fat | Remaining = target - eaten |
| Recipes | Calories and macros per 100 g | Batch total / cooked weight |
| Sleep Records | Duration | Light + deep + REM; awake time is left out |
| Workout Sets | Volume | Weight x reps |
| Workout Sets | Estimated 1RM | Epley: weight x (1 + reps / 30) |
| Workout Sessions | Total volume, reps and sets; duration | Completed sets only, without warm-ups |

These are for reading inside Notion. The website does not use the Daily Activity and Workout Sessions totals, because Notion's API only reads the first 25 linked rows; the totals are calculated from the rows instead.

Weekly averages, streaks, records and period comparisons belong to the Worker, because Notion cannot compare rows over time reliably.

## Rules the Worker must keep

The Worker's copy of these databases is `packages/shared/src/schema.ts`. Change it whenever Notion changes; `/setup/check` reports any difference. Photo and media files are not in it yet.

1. **One Daily Activity row per day**, titled `YYYY-MM-DD`. Look it up before creating it.
2. **Link each day to one goal**, the latest whose Effective From is not after that day. Two goals on a day would add together.
   Saving targets on the website also relinks days that already exist from that date on.
3. **Change targets by adding a goal row**, not by editing an old one, or past days change too.
4. **Food log values are for the amount eaten.** For example, 30 g of a food with 143 kcal per 100 g is saved as 42.9 kcal.
5. **Prevent duplicates** by looking up `Entry ID` (website) or the WHOOP id (sync) before writing. Notion does not enforce unique values.
6. **Compare progress only within the same exercise and equipment.**
7. **Archive foods, meals, recipes and exercises** instead of deleting them, so old logs keep their links.

8. **One exercise row per equipment variation**, linked to one piece of equipment. Each set also stores its equipment.
9. **Pull-ups, dips and similar:** weight is the added weight, so 0 means bodyweight only.

10. **Body Measurements has one row per date.** Saving again on a date adds to that row.
11. **Weeks run Monday to Sunday.**

12. **A night belongs to the day it ends on.** WHOOP's strain for the cycle that begins with that night goes to the same day.
13. **Hand-entered sleep stays in Daily Activity.** WHOOP's sleep goes to Sleep Records and is shown instead when both exist. A sync never changes the owner's check-in.

14. **Saved meals and recipes store their totals.** They are worked out when saved, so after correcting a food, open the meal and save it again. What was already logged never changes.
15. **Barcodes are saved with 13 digits** (or 8 for short ones). Lookups also match codes saved without their leading zero.
16. **Awards are worked out from the records, then saved once.** Each has a fixed Entry ID, such as `week:2026-12-14`, so checking again never repeats one. The app checks once a day on each device, after a workout, and when the awards page opens. Workouts count for two years back, food for 62 days. Awards already saved stay, even if the records or the weekly goal change later. A deleted award returns if it is still earned.

## Workout summaries

Finishing a workout writes its totals per exercise to `Summary` in Workout Sessions, as JSON. Charts read these instead of every set, which keeps a year of training to a few requests. A finished workout without a summary gets one the next time the progress page opens. After editing sets by hand in Notion, clear that workout's `Summary` to have it worked out again.

## Starter data

`apps/worker/src/catalog.ts` holds the starter equipment, exercises and program. The website copies it into Notion once, in small batches, and skips names that already exist. After that Notion is the only source: changing the file does not change existing rows.

## Ingredient and plan text

A Notion relation cannot hold a quantity, so two properties hold JSON written by the website. The relation next to each one is kept in step, so links still work inside Notion.

- `Ingredients` in Saved Meals and Recipes: `[{"food": "<page id>", "amount": 30, "unit": "g"}]`
- `Plan` in Workout Programs: `[{"exercise": "<page id>", "sets": 3, "reps": "8-12"}]`

This keeps the requested 16 databases. The cost is that quantities are awkward to edit by hand in Notion.
