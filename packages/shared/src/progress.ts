import { addDays } from './nutrition.ts';
import type { Row } from './schema.ts';

/** Progress calculations. Warm-up sets never count, and equipment types are never mixed. */

/** Totals for one exercise, on one piece of equipment, in one workout. */
export interface ExerciseSummary {
  exercise: string;
  equipment: string | null;
  sets: number;
  reps: number;
  volume: number;
  topWeight: number;
  /** Most reps done at the top weight. */
  topReps: number;
  /** Best estimated one-repetition maximum. */
  best1rm: number;
}

export interface FinishedWorkout {
  id: string;
  date: string;
  name: string;
  /** Null when the workout has no summary yet. */
  summary: ExerciseSummary[] | null;
}

export type Measurement = Row<'measurements'>;

const round = (value: number, decimals = 1) => {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

/** Epley's estimate, the same as in Notion. It is less reliable above about 12 reps. */
export const estimate1rm = (weight: number, reps: number): number =>
  reps <= 1 ? weight * reps : round(weight * (1 + reps / 30));

export function summarize(
  sets: {
    exercise: string;
    equipment: string | null;
    setType: string | null;
    weightKg: number | null;
    reps: number | null;
  }[],
): ExerciseSummary[] {
  const totals = new Map<string, ExerciseSummary>();
  for (const set of sets) {
    const weight = set.weightKg ?? 0;
    const reps = set.reps ?? 0;
    if (set.setType === 'Warm-up' || reps <= 0) continue;
    const key = `${set.exercise}:${set.equipment}`;
    const total = totals.get(key) ?? {
      exercise: set.exercise,
      equipment: set.equipment,
      sets: 0,
      reps: 0,
      volume: 0,
      topWeight: 0,
      topReps: 0,
      best1rm: 0,
    };
    total.sets += 1;
    total.reps += reps;
    total.volume = round(total.volume + weight * reps, 2);
    if (weight > total.topWeight || (weight === total.topWeight && reps > total.topReps)) {
      total.topWeight = weight;
      total.topReps = reps;
    }
    total.best1rm = Math.max(total.best1rm, estimate1rm(weight, reps));
    totals.set(key, total);
  }
  return [...totals.values()];
}

const NUMBERS = ['sets', 'reps', 'volume', 'topWeight', 'topReps', 'best1rm'] as const;

/** Returns null if the text is missing or was damaged by hand in Notion. */
export function parseSummary(text: string | null): ExerciseSummary[] | null {
  try {
    const items: unknown = JSON.parse(text ?? '');
    if (!Array.isArray(items)) return null;
    const valid = items.every(
      (item) =>
        typeof item?.exercise === 'string' &&
        (item.equipment === null || typeof item.equipment === 'string') &&
        NUMBERS.every((key) => Number.isFinite(item[key])),
    );
    return valid ? (items as ExerciseSummary[]) : null;
  } catch {
    return null;
  }
}

/** Weeks run Monday to Sunday. */
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

/** The first day of each week from one date to another. */
export function weeksBetween(from: string, to: string): string[] {
  const weeks: string[] = [];
  for (let week = weekStart(from); week <= to; week = addDays(week, 7)) weeks.push(week);
  return weeks;
}

export const PERIODS = ['week', 'month', 'quarter', 'half', 'year'] as const;
export type Period = (typeof PERIODS)[number];
export interface Range {
  from: string;
  to: string;
}

/**
 * A period up to today, and an equally long one before it. A week or month is compared with the same
 * days of the one before, because a whole week always beats half a week.
 */
export function comparePeriods(period: Period, today: string): { current: Range; previous: Range } {
  if (period === 'week') {
    const from = weekStart(today);
    return {
      current: { from, to: today },
      previous: { from: addDays(from, -7), to: addDays(today, -7) },
    };
  }
  if (period === 'month') {
    const from = `${today.slice(0, 8)}01`;
    const lastDayBefore = addDays(from, -1);
    const sameDay = `${lastDayBefore.slice(0, 8)}${today.slice(8)}`;
    return {
      current: { from, to: today },
      previous: {
        from: `${lastDayBefore.slice(0, 8)}01`,
        to: sameDay < lastDayBefore ? sameDay : lastDayBefore,
      },
    };
  }
  const days = { quarter: 91, half: 182, year: 365 }[period];
  const from = addDays(today, 1 - days);
  return {
    current: { from, to: today },
    previous: { from: addDays(from, -days), to: addDays(from, -1) },
  };
}

const within = (date: string, { from, to }: Range) => date >= from && date <= to;

export interface Totals {
  workouts: number;
  sets: number;
  reps: number;
  volume: number;
}

export function totalsFor(workouts: FinishedWorkout[], range: Range): Totals {
  const totals: Totals = { workouts: 0, sets: 0, reps: 0, volume: 0 };
  for (const workout of workouts) {
    if (!within(workout.date, range)) continue;
    totals.workouts += 1;
    for (const item of workout.summary ?? []) {
      totals.sets += item.sets;
      totals.reps += item.reps;
      totals.volume += item.volume;
    }
  }
  totals.volume = round(totals.volume, 2);
  return totals;
}

export const weeklyVolume = (workouts: FinishedWorkout[], range: Range) =>
  weeksBetween(range.from, range.to).map((week) => ({
    week,
    ...totalsFor(workouts, { from: week, to: addDays(week, 6) }),
  }));

/** Sets for each muscle group, most first. `muscleOf` finds an exercise's main muscle group. */
export function setsPerMuscle(
  workouts: FinishedWorkout[],
  range: Range,
  muscleOf: (exercise: string) => string | null | undefined,
): { muscle: string; sets: number }[] {
  const sets = new Map<string, number>();
  for (const workout of workouts) {
    if (!within(workout.date, range)) continue;
    for (const item of workout.summary ?? []) {
      const muscle = muscleOf(item.exercise);
      if (muscle) sets.set(muscle, (sets.get(muscle) ?? 0) + item.sets);
    }
  }
  return [...sets]
    .map(([muscle, count]) => ({ muscle, sets: count }))
    .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle));
}

export interface ExerciseHistory {
  key: string;
  exercise: string;
  equipment: string | null;
  /** Oldest first. */
  entries: (ExerciseSummary & { date: string })[];
  heaviest: { date: string; weight: number; reps: number };
  best1rm: { date: string; value: number };
  mostReps: { date: string; reps: number };
}

/** History and records for every exercise and equipment pair, most recently trained first. */
export function exerciseHistories(workouts: FinishedWorkout[]): ExerciseHistory[] {
  const histories = new Map<string, ExerciseHistory>();
  for (const { date, summary } of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const item of summary ?? []) {
      const key = `${item.exercise}:${item.equipment ?? ''}`;
      const history = histories.get(key) ?? {
        key,
        exercise: item.exercise,
        equipment: item.equipment,
        entries: [],
        heaviest: { date, weight: -1, reps: 0 },
        best1rm: { date, value: -1 },
        mostReps: { date, reps: -1 },
      };
      history.entries.push({ ...item, date });
      const { heaviest } = history;
      // Records are kept by whoever reached them first, so ties do not replace them.
      if (
        item.topWeight > heaviest.weight ||
        (item.topWeight === heaviest.weight && item.topReps > heaviest.reps)
      ) {
        history.heaviest = { date, weight: item.topWeight, reps: item.topReps };
      }
      if (item.best1rm > history.best1rm.value) history.best1rm = { date, value: item.best1rm };
      if (item.topReps > history.mostReps.reps) history.mostReps = { date, reps: item.topReps };
      histories.set(key, history);
    }
  }
  return [...histories.values()].sort((a, b) =>
    b.entries.at(-1)!.date.localeCompare(a.entries.at(-1)!.date),
  );
}

/** Average of each week that has at least one weighing, oldest first. */
export function weeklyAverages(entries: { date: string; value: number }[]) {
  const weeks = new Map<string, number[]>();
  for (const { date, value } of entries) {
    const week = weekStart(date);
    weeks.set(week, [...(weeks.get(week) ?? []), value]);
  }
  return [...weeks]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, values]) => ({
      week,
      value: round(values.reduce((sum, value) => sum + value, 0) / values.length, 2),
      count: values.length,
    }));
}
