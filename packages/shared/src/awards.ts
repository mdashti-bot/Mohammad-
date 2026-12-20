import type { NutritionDay } from './meals.ts';
import { addDays } from './nutrition.ts';
import { weekStart, type FinishedWorkout } from './progress.ts';
import type { RecoveryDay } from './recovery.ts';
import type { Row } from './schema.ts';

export type AwardType =
  | 'Personal record'
  | 'Workout streak'
  | 'Nutrition consistency'
  | 'Protein target'
  | 'Weekly workout goal'
  | 'Monthly achievement';

export interface Award {
  /** Always the same for the same achievement, so it is only ever given once. */
  key: string;
  type: AwardType;
  date: string;
  name: string;
  arabicName: string;
  value: number;
  unit: string;
  exercise?: string;
  equipment?: string | null;
  session?: string;
}

const WEEK_STREAKS = [2, 4, 8, 12, 26, 52];
const DAY_STREAKS = [3, 7, 14, 30];
const MONTH_WORKOUTS = [8, 12, 16, 20];

/** Arabic nouns change with the number: two, three to ten, and more. */
const arabicCount = (n: number, two: string, few: string, many: string) =>
  n === 2 ? two : `${n} ${n <= 10 ? few : many}`;

const unique = (dates: string[]) => [...new Set(dates)].sort();

/** Splits sorted dates into unbroken runs, each `step` days apart. */
function runs(dates: string[], step: number): string[][] {
  const result: string[][] = [];
  for (const date of dates) {
    const run = result.at(-1);
    if (run && addDays(run.at(-1)!, step) === date) run.push(date);
    else result.push([date]);
  }
  return result;
}

/** The weeks (by their Monday) in which enough different days had a workout, with the deciding day. */
function goalWeeks(workouts: FinishedWorkout[], goal: number): Map<string, string> {
  const weeks = new Map<string, string[]>();
  for (const date of unique(workouts.map((workout) => workout.date))) {
    const week = weekStart(date);
    weeks.set(week, [...(weeks.get(week) ?? []), date]);
  }
  return new Map([...weeks].flatMap(([week, days]) => (days.length >= goal ? [[week, days[goal - 1]!]] : [])));
}

/** How many weeks in a row reached the goal. The current week can add to it, but not break it. */
export function currentWeekStreak(workouts: FinishedWorkout[], goal: number, today: string): number {
  const reached = goalWeeks(workouts, goal);
  const thisWeek = weekStart(today);
  let streak = reached.has(thisWeek) ? 1 : 0;
  for (let week = addDays(thisWeek, -7); reached.has(week); week = addDays(week, -7)) streak++;
  return streak;
}

/** How many days in a row passed a test. Today can add to it, but not break it. */
export function currentDayStreak(
  days: NutritionDay[],
  passed: (day: NutritionDay) => boolean,
  today: string,
): number {
  const dates = new Set(days.filter(passed).map((day) => day.date));
  let streak = dates.has(today) ? 1 : 0;
  for (let date = addDays(today, -1); dates.has(date); date = addDays(date, -1)) streak++;
  return streak;
}

export const wasLogged = (day: NutritionDay): boolean => day.entries > 0;
export const reachedProtein = (day: NutritionDay): boolean =>
  day.entries > 0 && !!day.target?.protein && day.protein >= day.target.protein;

/**
 * Lifting more than in every earlier workout, with the same exercise and equipment. The first time is
 * a starting point, not a record. Exercises without added weight compare reps instead.
 */
function personalRecords(
  workouts: FinishedWorkout[],
  names: (exercise: string) => { name: string; arabicName: string },
): Award[] {
  const best = new Map<string, { weight: number; reps: number }>();
  const awards = new Map<string, Award>();
  for (const workout of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const { exercise, equipment, topWeight, topReps } of workout.summary ?? []) {
      const id = `${exercise}:${equipment ?? ''}`;
      const before = best.get(id);
      const weighted = topWeight > 0;
      const better = before && (topWeight > before.weight || (!weighted && before.weight === 0 && topReps > before.reps));
      if (better) {
        const { name, arabicName } = names(exercise);
        const key = `record:${id}:${workout.date}`;
        awards.set(key, {
          key,
          type: 'Personal record',
          date: workout.date,
          name: weighted ? `${name}: ${topWeight} kg × ${topReps}` : `${name}: ${topReps} reps`,
          arabicName: weighted ? `${arabicName}: ${topWeight} كغ × ${topReps}` : `${arabicName}: ${topReps} عدّة`,
          value: weighted ? topWeight : topReps,
          unit: weighted ? 'kg' : 'reps',
          exercise,
          equipment,
          session: workout.id,
        });
      }
      if (!before || better) best.set(id, { weight: topWeight, reps: topReps });
    }
  }
  return [...awards.values()];
}

/** Everything earned so far, oldest first. */
export function earnedAwards({
  workouts,
  weeklyGoal,
  nutrition,
  names,
}: {
  workouts: FinishedWorkout[];
  weeklyGoal: number;
  /** Consecutive days, oldest first. */
  nutrition: NutritionDay[];
  names: (exercise: string) => { name: string; arabicName: string };
}): Award[] {
  const awards = personalRecords(workouts, names);

  const weeks = goalWeeks(workouts, weeklyGoal);
  for (const [week, date] of weeks) {
    awards.push({
      key: `week:${week}`,
      type: 'Weekly workout goal',
      date,
      name: `Weekly goal: ${weeklyGoal} ${weeklyGoal === 1 ? 'workout' : 'workouts'}`,
      arabicName: `هدف الأسبوع: ${weeklyGoal === 1 ? 'تمرين واحد' : arabicCount(weeklyGoal, 'تمرينان', 'تمارين', 'تمرينًا')}`,
      value: weeklyGoal,
      unit: 'workouts',
    });
  }
  for (const run of runs([...weeks.keys()].sort(), 7)) {
    for (const length of WEEK_STREAKS.filter((n) => n <= run.length)) {
      awards.push({
        key: `week-streak:${length}:${run[0]}`,
        type: 'Workout streak',
        date: weeks.get(run[length - 1]!)!,
        name: `${length} weeks in a row`,
        arabicName: arabicCount(length, 'أسبوعان متتاليان', 'أسابيع متتالية', 'أسبوعًا متتاليًا'),
        value: length,
        unit: 'weeks',
      });
    }
  }

  const months = new Map<string, string[]>();
  for (const date of unique(workouts.map((workout) => workout.date))) {
    const month = date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), date]);
  }
  for (const [month, dates] of months) {
    for (const count of MONTH_WORKOUTS.filter((n) => n <= dates.length)) {
      awards.push({
        key: `month:${month}:${count}`,
        type: 'Monthly achievement',
        date: dates[count - 1]!,
        name: `${count} workouts in a month`,
        arabicName: `${arabicCount(count, 'تمرينان', 'تمارين', 'تمرينًا')} في شهر`,
        value: count,
        unit: 'workouts',
      });
    }
  }

  const dayStreaks = (
    type: AwardType,
    prefix: string,
    passed: (day: NutritionDay) => boolean,
    name: string,
    arabicName: string,
  ) => {
    for (const run of runs(nutrition.filter(passed).map((day) => day.date), 1)) {
      // This run may have begun before the days we can see, so its real start is unknown.
      if (run[0] === nutrition[0]?.date) continue;
      for (const length of DAY_STREAKS.filter((n) => n <= run.length)) {
        awards.push({
          key: `${prefix}:${length}:${run[0]}`,
          type,
          date: run[length - 1]!,
          name: name.replace('{n}', String(length)),
          arabicName: `${arabicName} ${arabicCount(length, 'يومين متتاليين', 'أيام متتالية', 'يومًا متتاليًا')}`,
          value: length,
          unit: 'days',
        });
      }
    }
  };
  dayStreaks('Nutrition consistency', 'logged', wasLogged, 'Food logged {n} days in a row', 'تسجيل الطعام');
  dayStreaks('Protein target', 'protein', reachedProtein, 'Protein target {n} days in a row', 'تحقيق هدف البروتين');

  return awards.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export interface AwardCheck {
  created: Row<'achievements'>[];
  /** Earned but not saved yet, because one request only saves a few. */
  remaining: number;
  streaks: { weeks: number; logged: number; protein: number };
}

export interface Dashboard {
  date: string;
  /** This week so far, Monday first; the last one is today. */
  nutrition: NutritionDay[];
  waterTarget: number | null;
  workout: {
    /** Today's program day, if there is one. */
    planned: string | null;
    active: string | null;
    done: string | null;
  };
  week: { goal: number; workoutDates: string[]; streak: number };
  weight: { average: number; change: number | null } | null;
  /** Today's, or yesterday's if today has nothing yet. */
  recovery: RecoveryDay | null;
  awards: Row<'achievements'>[];
}
