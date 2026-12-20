import {
  addDays,
  ingredientTotals,
  MAX_INGREDIENTS,
  nutritionDays,
  resourceOf,
  type Ingredient,
  type NutritionDay,
  type Resource,
  type Row,
} from '@fitness/shared';
import { isDate, isId, parseValues } from './convert.ts';
import { ApiError } from './errors.ts';
import type { Notion, Record_ } from './notion.ts';

/** A month and the one before it. */
const MAX_REPORT_DAYS = 62;

const invalid = (fields: Record<string, string>) =>
  new ApiError(422, 'invalid_input', 'Some values are not valid.', { fields });

const inputs: Record<'savedMeals' | 'recipes', Resource> = {
  savedMeals: {
    title: 'Saved meal',
    fields: {
      name: resourceOf('savedMeals').fields.name!,
      meal: resourceOf('savedMeals').fields.meal!,
    },
  },
  recipes: {
    title: 'Recipe',
    fields: {
      name: resourceOf('recipes').fields.name!,
      cookedWeight: { ...resourceOf('recipes').fields.cookedWeight!, required: true, min: 1 },
      servings: { ...resourceOf('recipes').fields.servings!, min: 1 },
      instructions: resourceOf('recipes').fields.instructions!,
    },
  },
};

function readIngredients(value: unknown): Ingredient[] {
  const valid =
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_INGREDIENTS &&
    value.every(
      (item) =>
        isId(item?.food) &&
        typeof item.amount === 'number' &&
        item.amount > 0 &&
        item.amount <= 100_000 &&
        ['g', 'ml', 'serving'].includes(item.unit),
    );
  if (!valid) throw invalid({ ingredients: `Must be 1 to ${MAX_INGREDIENTS} foods with amounts.` });
  return value.map(({ food, amount, unit }) => ({ food, amount, unit }));
}

/** Saves a meal or recipe, working out its totals from the foods as they are now. */
export async function saveDish(notion: Notion, body: unknown): Promise<Record_> {
  const { kind, id, ingredients: list, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (kind !== 'savedMeals' && kind !== 'recipes') {
    throw new ApiError(400, 'bad_request', 'Say whether this is a meal or a recipe.');
  }
  if (id !== undefined && !isId(id)) throw new ApiError(404, 'not_found', 'That record does not exist.');
  const values = parseValues(inputs[kind], rest, false);
  const ingredients = readIngredients(list);
  const ids = [...new Set(ingredients.map((item) => item.food))];
  const foods = new Map(
    (await Promise.all(ids.map((food) => notion.get('foods', food)))).map(
      (food, i) => [ids[i]!, food as Row<'foods'>] as const,
    ),
  );
  const totals = ingredientTotals(ingredients, (food) => foods.get(food));
  if (!totals) throw invalid({ ingredients: 'One of the foods is not measured that way.' });
  const row = { ...values, ...totals, foods: ids, ingredients: JSON.stringify(ingredients) };
  return id === undefined ? notion.create(kind, row) : notion.update(kind, id, row);
}

export async function readReport(notion: Notion, from: unknown, to: unknown): Promise<NutritionDay[]> {
  if (!isDate(from) || !isDate(to) || from > to || addDays(from, MAX_REPORT_DAYS) <= to) {
    throw new ApiError(400, 'bad_request', `Ask for 1 to ${MAX_REPORT_DAYS} days.`);
  }
  const [entries, goals, days] = await Promise.all([
    notion.listAll('foodLog', { from, to }, 15),
    notion.listAll('goals', { to }),
    notion.listAll('days', { from, to }),
  ]);
  return nutritionDays(
    from,
    to,
    entries as Row<'foodLog'>[],
    goals as Row<'goals'>[],
    days as Row<'days'>[],
  );
}
