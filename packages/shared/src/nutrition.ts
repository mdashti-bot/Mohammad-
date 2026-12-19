import type { Row } from './schema.ts';

/** Nutrition calculations, used by the website for previews and by the Worker for what is saved. */

export const MACROS = ['calories', 'protein', 'carbs', 'fat'] as const;
export type Macro = (typeof MACROS)[number];
export type Macros = Record<Macro, number>;
export type MaybeMacros = Record<Macro, number | null>;

export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;
export type Meal = (typeof MEALS)[number];
export type Unit = 'g' | 'ml' | 'serving';

export interface Measured {
  basis: string | null;
  servingSize: number | null;
}

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const mapMacros = (get: (macro: Macro) => number): Macros => ({
  calories: round(get('calories')),
  protein: round(get('protein')),
  carbs: round(get('carbs')),
  fat: round(get('fat')),
});

export const basisUnit = (food: Pick<Measured, 'basis'>): 'g' | 'ml' =>
  food.basis === 'per 100 ml' ? 'ml' : 'g';

/** The amount in the food's own unit, or null if the food cannot be measured that way. */
export function amountInBasis(food: Measured, amount: number, unit: Unit): number | null {
  if (unit === basisUnit(food)) return amount;
  return unit === 'serving' && food.servingSize ? amount * food.servingSize : null;
}

/** Values for an amount of food. Values are stored per 100 g or 100 ml. */
export const macrosFor = (per100: MaybeMacros, amount: number): Macros =>
  mapMacros((macro) => ((per100[macro] ?? 0) * amount) / 100);

export const sumMacros = (rows: MaybeMacros[]): Macros =>
  mapMacros((macro) => rows.reduce((total, row) => total + (row[macro] ?? 0), 0));

/** Changes a logged amount using the entry's own values, so later edits to the food do not matter. */
export const rescale = (entry: MaybeMacros, from: number, to: number): Macros =>
  mapMacros((macro) => ((entry[macro] ?? 0) * to) / from);

export const caloriesFromMacros = ({ protein, carbs, fat }: Omit<Macros, 'calories'>): number =>
  Math.round(protein * 4 + carbs * 4 + fat * 9);

const kuwaitDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kuwait',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day in Kuwait, as YYYY-MM-DD. */
export const todayInKuwait = (now = new Date()): string => kuwaitDate.format(now);

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export interface DaySummary {
  date: string;
  entries: Row<'foodLog'>[];
  goal: Row<'goals'> | null;
  waterMl: number;
}

/** A food found at USDA. Missing values are null, and must be filled in before saving. */
export interface FoodCandidate extends MaybeMacros {
  name: string;
  brand: string | null;
  basis: 'per 100 g' | 'per 100 ml';
  servingSize: number | null;
  sourceId: string;
  barcode: string | null;
}
