import {
  addDays,
  amountInBasis,
  macrosFor,
  resourceOf,
  type DaySummary,
  type Resource,
  type ResourceKey,
  type Row,
  type Unit,
  type Values,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { parseValues } from './convert.ts';
import type { CreateResult } from './coordinator.ts';
import { ApiError } from './errors.ts';
import type { ListOptions, Notion, Record_ } from './notion.ts';

const PAGE = 100;
const MAX_PAGES = 5;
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
    ...pick(log, 'entryId', 'date', 'meal', 'food', 'unit'),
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

async function listAll(notion: Notion, key: ResourceKey, options: ListOptions): Promise<Record_[]> {
  const items: Record_[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await notion.list(key, { ...options, cursor, limit: PAGE });
    items.push(...result.items);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return items;
}

/** Reads a day without creating anything, so looking through history leaves no empty rows. */
export async function readDay(notion: Notion, date: string): Promise<DaySummary> {
  const [entries, days, targets] = await Promise.all([
    listAll(notion, 'foodLog', { from: date, to: date }),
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
  const [foodId] = input.food as string[];
  const food = (await notion.get('foods', foodId!)) as Row<'foods'>;
  const amount = amountInBasis(food, input.amount as number, input.unit as Unit);
  if (amount === null) {
    throw new ApiError(422, 'invalid_input', 'Some values are not valid.', {
      fields: { unit: 'This food is not measured that way.' },
    });
  }
  const day = await ensureDay(coordinator, input.date as string);
  return coordinator.createOnce('foodLog', {
    ...input,
    food: [food.id],
    name: food.name,
    day: [day.id],
    ...macrosFor(food, amount),
  } as Values);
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
  const later = (await listAll(notion, 'goals', { from })).map((g) => ({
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
