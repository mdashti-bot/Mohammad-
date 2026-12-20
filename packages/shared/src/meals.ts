import {
  addDays,
  amountInBasis,
  macrosFor,
  MACROS,
  sumMacros,
  type Macros,
  type Measured,
  type MaybeMacros,
  type Unit,
} from './nutrition.ts';
import type { Row } from './schema.ts';

/** Saved meals, recipes, barcodes and nutrition reports. */

export interface Ingredient {
  food: string;
  amount: number;
  unit: Unit;
}
export const MAX_INGREDIENTS = 30;

/** Reads a stored ingredient list. Parts broken by hand in Notion are skipped. */
export function parseIngredients(text: string | null): Ingredient[] {
  let items: unknown;
  try {
    items = JSON.parse(text ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  return items.flatMap((item): Ingredient[] =>
    typeof item?.food === 'string' &&
    typeof item.amount === 'number' &&
    item.amount > 0 &&
    ['g', 'ml', 'serving'].includes(item.unit)
      ? [{ food: item.food, amount: item.amount, unit: item.unit }]
      : [],
  );
}

/** Adds up ingredients. Returns null if a food is missing or cannot be measured as asked. */
export function ingredientTotals(
  ingredients: Ingredient[],
  foodOf: (id: string) => (MaybeMacros & Measured) | undefined,
): Macros | null {
  const parts: Macros[] = [];
  for (const { food: id, amount, unit } of ingredients) {
    const food = foodOf(id);
    const measured = food ? amountInBasis(food, amount, unit) : null;
    if (!food || measured === null) return null;
    parts.push(macrosFor(food, measured));
  }
  return sumMacros(parts);
}

/** What an amount of a saved meal contains. One serving is the whole meal. */
export const mealPortion = (meal: MaybeMacros, servings: number): Macros => macrosFor(meal, servings * 100);

/** What an amount of a recipe contains, by cooked weight or by serving. Null if that is not known. */
export function recipePortion(
  recipe: MaybeMacros & { cookedWeight: number | null; servings: number | null },
  amount: number,
  unit: Unit,
): Macros | null {
  const whole = unit === 'g' ? recipe.cookedWeight : unit === 'serving' ? recipe.servings : null;
  return whole ? macrosFor(recipe, (amount / whole) * 100) : null;
}

/**
 * Checks a product barcode and returns it with 13 digits (or 8 for short ones), so that the same
 * product matches whether or not a leading zero was read. Returns null for anything else.
 */
export function normalizeBarcode(text: string): string | null {
  const digits = text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(digits)) return null;
  // From the right, digits count three times and once in turn; the total must end in 0.
  const sum = [...digits].reverse().reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  if (sum % 10 !== 0 || Number(digits) === 0) return null;
  if (digits.length === 8) return digits;
  if (digits.length === 14) return digits.startsWith('0') ? digits.slice(1) : null;
  return digits.padStart(13, '0');
}

export interface BarcodeResult {
  barcode: string;
  /** Already saved by the owner. */
  food: Row<'foods'> | null;
  /** Found in a public database; the owner should check it against the label. */
  candidate: FoodCandidate | null;
}

/** A food from a public database. Missing values are null, and must be filled in before saving. */
export interface FoodCandidate extends MaybeMacros {
  source: 'USDA' | 'Barcode lookup';
  name: string;
  arabicName?: string | null;
  brand: string | null;
  basis: 'per 100 g' | 'per 100 ml';
  servingSize: number | null;
  sourceId: string;
  barcode: string | null;
}

export interface NutritionDay extends Macros {
  date: string;
  entries: number;
  waterMl: number;
  target: Macros | null;
}

/** One row for every date in the range, with the targets that applied on it. */
export function nutritionDays(
  from: string,
  to: string,
  entries: (MaybeMacros & { date: string | null })[],
  goals: (MaybeMacros & { effectiveFrom: string | null })[],
  water: { date: string | null; waterMl: number | null }[],
): NutritionDay[] {
  const byDate = new Map<string, MaybeMacros[]>();
  for (const entry of entries) {
    if (entry.date) byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);
  }
  const newestFirst = goals
    .filter((goal) => goal.effectiveFrom)
    .sort((a, b) => b.effectiveFrom!.localeCompare(a.effectiveFrom!));
  const days: NutritionDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const eaten = byDate.get(date) ?? [];
    const goal = newestFirst.find((g) => g.effectiveFrom! <= date);
    days.push({
      date,
      ...sumMacros(eaten),
      entries: eaten.length,
      waterMl: water.find((day) => day.date === date)?.waterMl ?? 0,
      target: goal ? sumMacros([goal]) : null,
    });
  }
  return days;
}

export interface NutritionSummary {
  days: number;
  loggedDays: number;
  average: Macros | null;
  averageWater: number | null;
  averageTarget: Macros | null;
  /** Days with targets, and how many of them met each one. */
  targetDays: number;
  proteinDays: number;
  calorieDays: number;
}

const CALORIE_MARGIN = 0.1;

/** Averages over the days with food logged. Days without any would pull the averages down. */
export function summarizeNutrition(days: NutritionDay[]): NutritionSummary {
  const logged = days.filter((day) => day.entries > 0);
  const withTarget = logged.filter((day) => day.target);
  const watered = days.filter((day) => day.waterMl > 0);
  const mean = (rows: Macros[]): Macros | null => {
    if (rows.length === 0) return null;
    const total = sumMacros(rows);
    return Object.fromEntries(MACROS.map((m) => [m, Math.round((total[m] / rows.length) * 10) / 10])) as Macros;
  };
  return {
    days: days.length,
    loggedDays: logged.length,
    average: mean(logged),
    averageWater: watered.length
      ? Math.round(watered.reduce((sum, day) => sum + day.waterMl, 0) / watered.length)
      : null,
    averageTarget: mean(withTarget.map((day) => day.target!)),
    targetDays: withTarget.length,
    proteinDays: withTarget.filter((day) => day.protein >= day.target!.protein).length,
    calorieDays: withTarget.filter(
      (day) => Math.abs(day.calories - day.target!.calories) <= day.target!.calories * CALORIE_MARGIN,
    ).length,
  };
}
