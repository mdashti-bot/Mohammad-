import {
  addDays,
  currentDayStreak,
  currentWeekStreak,
  earnedAwards,
  joinRecovery,
  nutritionDays,
  parseSummary,
  reachedProtein,
  resourceOf,
  todayInKuwait,
  wasLogged,
  weeklyAverages,
  weekStart,
  type AwardCheck,
  type Dashboard,
  type FinishedWorkout,
  type Resource,
  type Row,
  type WorkoutSession,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { parseValues } from './convert.ts';
import { readReport } from './meals.ts';
import type { Notion } from './notion.ts';
import { readWorkouts } from './progress.ts';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STREAK_WEEKS = 26;
const WEIGHT_DAYS = 28;
/** Days of food read for streaks. The longest one counted is 30. */
const FOOD_DAYS = 62;
/** Awards saved per request, to stay within Cloudflare's limits. */
const AWARD_BATCH = 8;
const DEFAULT_GOAL = 3;

/** The owner's weekly goal or, until it is chosen, the number of days in the program. */
export async function weeklyGoal(notion: Notion): Promise<{ goal: number; programs: Row<'programs'>[] }> {
  const [profile, programs] = await Promise.all([
    notion.list('profile', { limit: 1 }),
    notion.list('programs', { limit: 100 }),
  ]);
  const rows = programs.items as Row<'programs'>[];
  const chosen = profile.items[0]?.weeklyWorkoutGoal as number | null | undefined;
  return { goal: chosen || rows.filter((row) => row.weekday).length || DEFAULT_GOAL, programs: rows };
}

const goalInput: Resource = {
  title: 'Weekly goal',
  fields: {
    weeklyWorkoutGoal: { ...resourceOf('profile').fields.weeklyWorkoutGoal!, required: true, min: 1, max: 7 },
  },
};

export async function setWeeklyGoal(notion: Notion, body: unknown): Promise<{ goal: number }> {
  const { weeklyWorkoutGoal } = parseValues(goalInput, body, false);
  const goal = Math.round(weeklyWorkoutGoal as number);
  const [profile] = (await notion.list('profile', { limit: 1 })).items;
  if (profile) await notion.update('profile', profile.id, { weeklyWorkoutGoal: goal });
  else await notion.create('profile', { name: 'Owner', weeklyWorkoutGoal: goal });
  return { goal };
}

export const readWeeklyGoal = async (notion: Notion) => ({ goal: (await weeklyGoal(notion)).goal });

/** Everything the home screen shows, in one request. */
export async function readDashboard(notion: Notion): Promise<Dashboard> {
  const today = todayInKuwait();
  const monday = weekStart(today);
  const yesterday = addDays(today, -1);
  const week = { from: monday, to: today };
  const recent = { from: yesterday, to: today };
  const [{ goal, programs }, entries, goals, days, sessions, active, measurements, recoveries, sleeps, awards] =
    await Promise.all([
      weeklyGoal(notion),
      notion.listAll('foodLog', week),
      notion.listAll('goals', { to: today }, 1),
      notion.listAll('days', { from: monday < yesterday ? monday : yesterday, to: today }),
      notion.listAll('sessions', {
        where: { status: 'Completed' },
        from: addDays(monday, -7 * STREAK_WEEKS),
        to: today,
      }),
      notion.list('sessions', { where: { status: 'In progress' }, limit: 1 }),
      notion.listAll('measurements', { from: addDays(today, -WEIGHT_DAYS), to: today }),
      notion.list('recovery', { ...recent, limit: 5 }),
      notion.list('sleep', { ...recent, limit: 10 }),
      notion.list('achievements', { limit: 3 }),
    ]);

  const finished = (sessions as WorkoutSession[]).flatMap((session): FinishedWorkout[] =>
    session.date
      ? [{ id: session.id, date: session.date, name: session.name ?? '', summary: parseSummary(session.summary) }]
      : [],
  );
  const weights = weeklyAverages(
    (measurements as Row<'measurements'>[]).flatMap((row) =>
      row.date && row.weightKg !== null ? [{ date: row.date, value: row.weightKg }] : [],
    ),
  );
  const latest = weights.at(-1);
  const before = weights.at(-2);
  const felt = joinRecovery(
    (days as Row<'days'>[]).filter((day) => day.date && day.date >= yesterday),
    recoveries.items as Row<'recovery'>[],
    sleeps.items as Row<'sleep'>[],
  ).filter(
    (day) =>
      day.sleepHours !== null ||
      [day.sleepQuality, day.soreness, day.fatigue, day.energy, day.whoop.recovery].some((v) => v !== null),
  );
  const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()];
  return {
    date: today,
    nutrition: nutritionDays(
      monday,
      today,
      entries as Row<'foodLog'>[],
      goals as Row<'goals'>[],
      days as Row<'days'>[],
    ),
    waterTarget: (goals[0]?.waterMl as number | null | undefined) ?? null,
    workout: {
      planned: programs.find((program) => program.weekday === weekday)?.name ?? null,
      active: (active.items[0]?.name as string | undefined) ?? null,
      done: finished.find((workout) => workout.date === today)?.name ?? null,
    },
    week: {
      goal,
      workoutDates: [...new Set(finished.map((w) => w.date).filter((date) => date >= monday))].sort(),
      streak: currentWeekStreak(finished, goal, today),
    },
    weight: latest
      ? {
          average: latest.value,
          change: before ? Math.round((latest.value - before.value) * 10) / 10 : null,
        }
      : null,
    recovery: felt.at(-1) ?? null,
    awards: awards.items as Row<'achievements'>[],
  };
}

/** Works out what has been earned, and saves anything new. */
export async function checkAwards(notion: Notion, coordinator: Coordinator): Promise<AwardCheck> {
  const today = todayInKuwait();
  const [workouts, nutrition, exercises, { goal }, saved] = await Promise.all([
    readWorkouts(notion),
    readReport(notion, addDays(today, 1 - FOOD_DAYS), today),
    notion.listAll('exercises'),
    weeklyGoal(notion),
    notion.listAll('achievements', {}, 10),
  ]);
  const exerciseOf = new Map((exercises as Row<'exercises'>[]).map((row) => [row.id, row]));
  const names = (id: string) => {
    const name = exerciseOf.get(id)?.name ?? 'Exercise';
    return { name, arabicName: exerciseOf.get(id)?.arabicName ?? name };
  };
  const known = new Set(saved.map((row) => row.entryId));
  // Newest first, so that a long history does not hold back today's award.
  const missing = earnedAwards({ workouts, weeklyGoal: goal, nutrition, names })
    .filter((award) => !known.has(award.key))
    .reverse();
  const created: Row<'achievements'>[] = [];
  for (const award of missing.slice(0, AWARD_BATCH)) {
    const { record } = await coordinator.createOnce('achievements', {
      name: award.name,
      arabicName: award.arabicName,
      type: award.type,
      dateEarned: award.date,
      value: award.value,
      unit: award.unit,
      exercise: award.exercise && exerciseOf.has(award.exercise) ? [award.exercise] : [],
      equipment: award.equipment ? [award.equipment] : [],
      session: award.session ? [award.session] : [],
      entryId: award.key,
    });
    created.push(record as Row<'achievements'>);
  }
  return {
    created,
    remaining: missing.length - created.length,
    streaks: {
      weeks: currentWeekStreak(workouts, goal, today),
      logged: currentDayStreak(nutrition, wasLogged, today),
      protein: currentDayStreak(nutrition, reachedProtein, today),
    },
  };
}
