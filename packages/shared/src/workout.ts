import type { Row } from './schema.ts';

export const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core',
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const SET_TYPES = ['Working', 'Warm-up', 'Drop set'] as const;
export type SetType = (typeof SET_TYPES)[number];

export type Exercise = Row<'exercises'>;
export type EquipmentItem = Row<'equipment'>;
export type Program = Row<'programs'>;
export type WorkoutSession = Row<'sessions'>;
export type WorkoutSet = Row<'sets'>;

export interface Library {
  equipment: EquipmentItem[];
  exercises: Exercise[];
  programs: Program[];
  /** A workout that was started but not finished, on any device. */
  active: WorkoutSession | null;
}

/** The most recent workout containing an exercise with the same equipment. */
export interface LastTime {
  date: string;
  sets: Pick<WorkoutSet, 'setNumber' | 'setType' | 'weightKg' | 'reps' | 'rpe'>[];
}

export interface PlanItem {
  exercise: string;
  sets: number;
  reps: string;
}

/** Reads a program's plan. Text edited by hand in Notion may be broken, so bad parts are skipped. */
export function parsePlan(text: string | null): PlanItem[] {
  let items: unknown;
  try {
    items = JSON.parse(text ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  return items.flatMap((item): PlanItem[] => {
    if (typeof item?.exercise !== 'string') return [];
    const sets = Math.round(Number(item.sets));
    return [
      {
        exercise: item.exercise,
        sets: sets >= 1 && sets <= 20 ? sets : 3,
        reps: typeof item.reps === 'string' ? item.reps.slice(0, 20) : '',
      },
    ];
  });
}

/**
 * Picks exercises for one muscle group: only those the gym has equipment for, the owner's preferred
 * ones first, then as many different kinds of equipment and movements as possible.
 */
export function exerciseOptions(
  library: Pick<Library, 'equipment' | 'exercises'>,
  muscle: string,
  count = 5,
  exclude: readonly string[] = [],
): Exercise[] {
  const equipment = new Map(library.equipment.map((item) => [item.id, item]));
  const usable = library.exercises.filter(
    (exercise) =>
      exercise.muscleGroup === muscle &&
      !exercise.archived &&
      !exclude.includes(exercise.id) &&
      exercise.equipment.every((id) => equipment.get(id)?.available),
  );
  const picked: Exercise[] = [];
  const typeOf = (exercise: Exercise) => equipment.get(exercise.equipment[0] ?? '')?.type ?? '';
  while (picked.length < count && picked.length < usable.length) {
    let best: Exercise | undefined;
    let bestScore = -1;
    for (const exercise of usable) {
      if (picked.includes(exercise)) continue;
      const score =
        (exercise.preferred ? 8 : 0) +
        (exercise.equipment.some((id) => equipment.get(id)?.favorite) ? 4 : 0) +
        (picked.some((p) => typeOf(p) === typeOf(exercise)) ? 0 : 2) +
        (picked.some((p) => p.movementPattern === exercise.movementPattern) ? 0 : 1);
      if (score > bestScore) [best, bestScore] = [exercise, score];
    }
    picked.push(best!);
  }
  return picked;
}
