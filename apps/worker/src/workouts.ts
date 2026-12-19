import {
  resourceOf,
  todayInKuwait,
  type EquipmentItem,
  type Exercise,
  type LastTime,
  type Library,
  type Program,
  type Resource,
  type Values,
  type WorkoutSession,
  type WorkoutSet,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { catalog } from './catalog.ts';
import { isId, parseValues, sameId } from './convert.ts';
import type { CreateResult } from './coordinator.ts';
import { ApiError } from './errors.ts';
import type { Notion } from './notion.ts';

/** Starter rows added per request, to stay within Cloudflare's and Notion's limits. */
const STARTER_BATCH = 6;
const MAX_EXERCISES = 15;

const byOrder = (a: { order: number | null }, b: { order: number | null }) =>
  (a.order ?? Infinity) - (b.order ?? Infinity);

export async function readLibrary(notion: Notion): Promise<Library> {
  const [equipment, exercises, programs, active] = await Promise.all([
    notion.listAll('equipment'),
    notion.listAll('exercises', { where: { archived: 'false' } }),
    notion.listAll('programs'),
    notion.list('sessions', { where: { status: 'In progress' }, limit: 1 }),
  ]);
  return {
    equipment: equipment as EquipmentItem[],
    exercises: exercises as Exercise[],
    programs: (programs as Program[]).sort(byOrder),
    active: (active.items[0] as WorkoutSession | undefined) ?? null,
  };
}

const startInput: Resource = {
  title: 'Start workout',
  fields: {
    name: resourceOf('sessions').fields.name!,
    program: resourceOf('sessions').fields.program!,
    entryId: resourceOf('sessions').fields.entryId!,
  },
};

export async function startWorkout(coordinator: Coordinator, body: unknown): Promise<CreateResult> {
  const values = parseValues(startInput, body, false);
  const date = todayInKuwait();
  const day = await coordinator.createOnce('days', { name: date, date });
  return coordinator.createOnce('sessions', {
    ...values,
    date,
    day: [day.record.id],
    status: 'In progress',
    startedAt: new Date().toISOString(),
  });
}

/**
 * Finds what was lifted last time, for `exercise` or `exercise:equipment` ids separated by commas.
 * Equipment is part of the match, because weights on different equipment are not comparable.
 */
export async function lastTimes(
  notion: Notion,
  wanted: string,
  currentSession: string | null,
): Promise<Record<string, LastTime | null>> {
  const pairs = wanted.split(',').map((pair) => pair.split(':'));
  if (pairs.length > MAX_EXERCISES || !pairs.flat().every(isId)) {
    throw new ApiError(400, 'bad_request', 'Ask for up to 15 exercises by id.');
  }
  const found = await Promise.all(
    pairs.map(async ([exercise, equipment]): Promise<[string, LastTime | null]> => {
      const { items } = await notion.list('sets', {
        where: { exercise: exercise!, ...(equipment && { equipment }) },
        limit: 40,
      });
      const earlier = (items as WorkoutSet[]).filter(
        (set) => !currentSession || !sameId(set.session[0] ?? '', currentSession),
      );
      const latest = earlier[0];
      if (!latest) return [exercise!, null];
      const sets = earlier
        .filter((set) => set.session[0] === latest.session[0])
        .sort((a, b) => (a.setNumber ?? 0) - (b.setNumber ?? 0))
        .map(({ setNumber, setType, weightKg, reps, rpe }) => ({ setNumber, setType, weightKg, reps, rpe }));
      return [exercise!, { date: latest.date ?? '', sets }];
    }),
  );
  return Object.fromEntries(found);
}

/** Copies part of the starter catalogue. Rows whose name already exists are left as they are. */
export async function addStarter(
  notion: Notion,
  coordinator: Coordinator,
  body: unknown,
): Promise<{ done: number; total: number }> {
  const from = (body as { from?: unknown } | null)?.from;
  const total = catalog.equipment.length + catalog.exercises.length + catalog.programs.length;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 0 || from > total) {
    throw new ApiError(400, 'bad_request', 'Say where to start from.');
  }
  const [equipment, exercises, programs] = await Promise.all([
    notion.listAll('equipment'),
    notion.listAll('exercises'),
    notion.listAll('programs'),
  ]);
  const ids = {
    equipment: new Map(equipment.map((row) => [row.name as string, row.id])),
    exercises: new Map(exercises.map((row) => [row.name as string, row.id])),
    programs: new Map(programs.map((row) => [row.name as string, row.id])),
  };
  const ensure = async (key: keyof typeof ids, name: string, values: () => Promise<Values> | Values) => {
    const known = ids[key].get(name);
    if (known) return known;
    const { record } = await coordinator.createOnce(key, await values(), 'name');
    ids[key].set(name, record.id);
    return record.id;
  };
  const addEquipment = (name: string) =>
    ensure('equipment', name, () => ({ ...catalog.equipment.find((item) => item.name === name)! }));
  const addExercise = (name: string) =>
    ensure('exercises', name, async () => {
      const item = catalog.exercises.find((exercise) => exercise.values.name === name)!;
      return { ...item.values, equipment: [await addEquipment(item.equipmentName)] };
    });
  const addProgram = (name: string) =>
    ensure('programs', name, async () => {
      const { plan, ...program } = catalog.programs.find((item) => item.name === name)!;
      const items = [];
      for (const [exercise, sets, reps] of plan) {
        items.push({ exercise: await addExercise(exercise), sets, reps });
      }
      return {
        ...program,
        program: 'Push Pull Legs',
        active: true,
        exercises: items.map((item) => item.exercise),
        plan: JSON.stringify(items),
      };
    });

  const steps = [
    ...catalog.equipment.map((item) => () => addEquipment(item.name)),
    ...catalog.exercises.map((item) => () => addExercise(item.values.name)),
    ...catalog.programs.map((item) => () => addProgram(item.name)),
  ];
  const batch = steps.slice(from, from + STARTER_BATCH);
  for (const step of batch) await step();
  return { done: from + batch.length, total };
}
