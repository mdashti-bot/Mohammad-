import {
  addDays,
  amountInBasis,
  macrosFor,
  mealPortion,
  recipePortion,
  resourceOf,
  type DaySummary,
  type Macros,
  type Resource,
  type Row,
  type Unit,
  type Values,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { parseValues } from './convert.ts';
import type { CreateResult } from './coordinator.ts';
import { ApiError } from './errors.ts';
import type { Notion, Record_ } from './notion.ts';

/** Cloudflare's free plan limits how many calls one request may make. */
const MAX_RELINKED_DAYS = 20;

const log = resourceOf('foodLog').fields;
const goals = resourceOf('goals').fields;
const pick = (fields: Resource['fields'], ...keys: string[]): Resource['fields'] =>
  Object.fromEntries(keys.map((key) => [key, { ...fields[key]!, required: true }]));

// Request bodies are checked by the same rules as records.
const logInput: Resource = {
  title: 'Log food',
  fields: {
    ...pick(log, 'entryId', 'date', 'meal', 'unit'),
    food: log.food!,
    savedMeal: log.savedMeal!,
    recipe: log.recipe!,
    amount: { ...log.amount!, required: true, min: 0.01, max: 10_000 },
  },
};
const waterInput: Resource = {
  title: 'Water',
  fields: pick(resourceOf('days').fields, 'date', 'waterMl'),
};
const goalInput: Resource = {
  title: 'Targets',
  fields: { ...pick(goals, 'effectiveFrom', 'calories', 'protein', 'carbs', 'fat'), waterMl: goals.waterMl! },
};

/** Reads a day without creating anything, so looking through history leaves no empty rows. */
export async function readDay(notion: Notion, date: string): Promise<DaySummary> {
  const [entries, days, targets] = await Promise.all([
    notion.listAll('foodLog', { from: date, to: date }),
    notion.list('days', { where: { date }, limit: 1 }),
    notion.list('goals', { to: date, limit: 1 }),
  ]);
  return {
    date,
    entries: entries as Row<'foodLog'>[],
    goal: (targets.items[0] as Row<'goals'> | undefined) ?? null,
    waterMl: (days.items[0]?.waterMl as number | null | undefined) ?? 0,
  };
}

const ensureDay = async (coordinator: Coordinator, date: string): Promise<Record_> =>
  (await coordinator.createOnce('days', { name: date, date })).record;

/** Saves what was eaten, with the values as they are now, so history never changes by itself. */
export async function logFood(
  notion: Notion,
  coordinator: Coordinator,
  body: unknown,
): Promise<CreateResult> {
  const input = parseValues(logInput, body, false);
  const { name, values } = await portion(notion, input);
  if (!values) throw invalid({ unit: 'This is not measured that way.' });
  const day = await ensureDay(coordinator, input.date as string);
  return coordinator.createOnce('foodLog', { ...input, ...values, name, day: [day.id] } as Values);
}

const invalid = (fields: Record<string, string>) =>
  new ApiError(422, 'invalid_input', 'Some values are not valid.', { fields });

/** Works out what was eaten, from a single food, a saved meal or a recipe. */
async function portion(notion: Notion, input: Values): Promise<{ name: string; values: Macros | null }> {
  const amount = input.amount as number;
  const unit = input.unit as Unit;
  const chosen = (['food', 'savedMeal', 'recipe'] as const).flatMap((kind) =>
    ((input[kind] as string[] | undefined) ?? []).map((id) => ({ kind, id })),
  );
  const [item] = chosen;
  if (!item || chosen.length > 1) throw invalid({ food: 'Choose one food, meal or recipe.' });
  if (item.kind === 'food') {
    const food = (await notion.get('foods', item.id)) as Row<'foods'>;
    const measured = amountInBasis(food, amount, unit);
    return { name: food.name ?? '', values: measured === null ? null : macrosFor(food, measured) };
  }
  if (item.kind === 'savedMeal') {
    const meal = (await notion.get('savedMeals', item.id)) as Row<'savedMeals'>;
    return { name: meal.name ?? '', values: unit === 'serving' ? mealPortion(meal, amount) : null };
  }
  const recipe = (await notion.get('recipes', item.id)) as Row<'recipes'>;
  return { name: recipe.name ?? '', values: recipePortion(recipe, amount, unit) };
}

export async function setWater(
  notion: Notion,
  coordinator: Coordinator,
  body: unknown,
): Promise<{ waterMl: number }> {
  const { date, waterMl } = parseValues(waterInput, body, false) as { date: string; waterMl: number };
  const day = await ensureDay(coordinator, date);
  await notion.update('days', day.id, { waterMl });
  return { waterMl };
}

/** Saves targets from a date on. Earlier days keep the targets they had. */
export async function setGoal(notion: Notion, body: unknown): Promise<Record_> {
  const values = parseValues(goalInput, body, false);
  const from = values.effectiveFrom as string;
  const later = (await notion.listAll('goals', { from })).map((g) => ({
    id: g.id,
    from: g.effectiveFrom as string,
  }));
  const same = later.find((g) => g.from === from);
  const goal = same
    ? await notion.update('goals', same.id, values)
    : await notion.create('goals', { ...values, name: `Targets from ${from}` });

  // Days that already exist from this date on, up to the next change, should use these targets.
  const next = later
    .map((g) => g.from)
    .filter((date) => date > from)
    .sort()[0];
  const days = await notion.list('days', {
    from,
    ...(next && { to: addDays(next, -1) }),
    limit: MAX_RELINKED_DAYS,
  });
  for (const day of days.items) {
    if ((day.goal as string[])[0] !== goal.id) await notion.update('days', day.id, { goal: [goal.id] });
  }
  return goal;
}
