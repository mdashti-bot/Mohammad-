import {
  normalizeBarcode,
  nutritionDays,
  parseIngredients,
  recipePortion,
  summarizeNutrition,
} from '@fitness/shared';
import { describe, expect, it } from 'vitest';
import { call, create, items, world } from '../test/harness.ts';

const DATE = '2026-02-15';
const rice = { name: 'Rice', basis: 'per 100 g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };
const chicken = { name: 'Chicken', basis: 'per 100 g', calories: 165, protein: 31, carbs: 0, fat: 3.6 };
const laban = { name: 'Laban', basis: 'per 100 ml', calories: 60, protein: 3, carbs: 5, fat: 3, servingSize: 180 };

const save = (body: object) => call('POST', '/nutrition/dish', body);
const log = (body: object) =>
  call('POST', '/nutrition/log', { entryId: 'm-1', date: DATE, meal: 'Lunch', amount: 1, unit: 'serving', ...body });

describe('saved meals', () => {
  it('add up their foods, in grams, millilitres and servings', async () => {
    const [a, b, c] = [await create('foods', rice), await create('foods', chicken), await create('foods', laban)];
    const { status, data } = await save({
      kind: 'savedMeals',
      name: 'Lunch box',
      meal: 'Lunch',
      ingredients: [
        { food: a.id, amount: 200, unit: 'g' },
        { food: b.id, amount: 150, unit: 'g' },
        { food: c.id, amount: 1, unit: 'serving' },
      ],
    });
    expect(status).toBe(200);
    expect(data).toMatchObject({ calories: 615.5, protein: 57.3, carbs: 65, fat: 11.4, foods: [a.id, b.id, c.id] });
    expect(parseIngredients(data.ingredients)).toHaveLength(3);
  });

  it('are logged whole or in part as one entry, and repeats do not double it', async () => {
    const food = await create('foods', chicken);
    const meal = (await save({ kind: 'savedMeals', name: 'Plate', ingredients: [{ food: food.id, amount: 200, unit: 'g' }] })).data;
    const half = await log({ savedMeal: [meal.id], amount: 0.5 });
    expect(half.data).toMatchObject({ name: 'Plate', calories: 165, protein: 31, savedMeal: [meal.id], food: [] });
    await log({ savedMeal: [meal.id], amount: 0.5 });
    expect(await items('/data/foodLog')).toHaveLength(1);
    expect((await log({ entryId: 'm-2', savedMeal: [meal.id], unit: 'g' })).status).toBe(422);
  });

  it('are worked out again when changed, leaving the log alone', async () => {
    const food = await create('foods', chicken);
    const meal = (await save({ kind: 'savedMeals', name: 'Plate', ingredients: [{ food: food.id, amount: 200, unit: 'g' }] })).data;
    await log({ savedMeal: [meal.id] });
    const changed = await save({ kind: 'savedMeals', id: meal.id, name: 'Plate', ingredients: [{ food: food.id, amount: 100, unit: 'g' }] });
    expect(changed.data).toMatchObject({ id: meal.id, calories: 165 });
    expect((await items('/data/foodLog'))[0].calories).toBe(330);
    expect(await items('/data/savedMeals')).toHaveLength(1);
  });

  it('reject bad ingredient lists', async () => {
    const food = await create('foods', chicken);
    const bad = [
      undefined,
      [],
      [{ food: 'nope', amount: 1, unit: 'g' }],
      [{ food: food.id, amount: 0, unit: 'g' }],
      [{ food: food.id, amount: 1, unit: 'cup' }],
      [{ food: food.id, amount: 1, unit: 'ml' }],
      Array(31).fill({ food: food.id, amount: 1, unit: 'g' }),
    ];
    for (const ingredients of bad) {
      const { status, error } = await save({ kind: 'savedMeals', name: 'x', ingredients });
      expect(status).toBe(422);
      expect(error.fields).toHaveProperty('ingredients');
    }
    expect((await save({ kind: 'foods', name: 'x' })).status).toBe(400);
  });
});

describe('recipes', () => {
  it('are logged by cooked weight or by serving', async () => {
    const food = await create('foods', rice);
    const recipe = (await save({
      kind: 'recipes',
      name: 'Pilaf',
      ingredients: [{ food: food.id, amount: 1000, unit: 'g' }],
      cookedWeight: 800,
      servings: 4,
    })).data;
    expect(recipe.calories).toBe(1300);
    expect((await log({ recipe: [recipe.id], amount: 200, unit: 'g' })).data).toMatchObject({ name: 'Pilaf', calories: 325 });
    expect((await log({ entryId: 'r-2', recipe: [recipe.id] })).data.calories).toBe(325);
    expect((await log({ entryId: 'r-3', recipe: [recipe.id], unit: 'ml' })).status).toBe(422);
  });

  it('need a cooked weight, but not a number of servings', async () => {
    const food = await create('foods', rice);
    const ingredients = [{ food: food.id, amount: 100, unit: 'g' }];
    expect((await save({ kind: 'recipes', name: 'x', ingredients })).error.fields).toHaveProperty('cookedWeight');
    const recipe = (await save({ kind: 'recipes', name: 'x', ingredients, cookedWeight: 100 })).data;
    expect(recipePortion(recipe, 1, 'serving')).toBeNull();
    expect((await log({ recipe: [recipe.id] })).status).toBe(422);
  });

  it('log exactly one thing at a time', async () => {
    const food = await create('foods', rice);
    expect((await log({ unit: 'g' })).status).toBe(422);
    expect((await log({ food: [food.id], recipe: [food.id], unit: 'g' })).status).toBe(422);
  });
});

describe('barcodes', () => {
  it('are checked, and matched with or without a leading zero', () => {
    expect(normalizeBarcode('3017620422003')).toBe('3017620422003');
    expect(normalizeBarcode('034000141739')).toBe('0034000141739');
    expect(normalizeBarcode('0034000141739')).toBe('0034000141739');
    expect(normalizeBarcode('٣٠١٧٦٢٠٤٢٢٠٠٣')).toBe('3017620422003');
    expect(normalizeBarcode('96385074')).toBe('96385074');
    for (const bad of ['3017620422004', '123', '', 'abc', '0000000000000', 'https://x.example']) {
      expect(normalizeBarcode(bad)).toBeNull();
    }
  });

  const find = async (code: string) => call('GET', `/nutrition/barcode?code=${code}`);

  it('find the owner’s own food first', async () => {
    const own = await create('foods', { ...rice, barcode: '034000141739' });
    expect((await find('0034000141739')).data).toMatchObject({ food: { id: own.id }, candidate: null });
  });

  it('find products in Open Food Facts, with Arabic names and liquids', async () => {
    expect((await find('3017620422003')).data).toMatchObject({
      food: null,
      candidate: {
        source: 'Barcode lookup',
        name: 'Nutella',
        arabicName: 'نوتيلا',
        brand: 'Ferrero',
        basis: 'per 100 g',
        calories: 539,
        protein: 6.3,
        barcode: '3017620422003',
      },
    });
    expect((await find('5449000000996')).data.candidate).toMatchObject({ basis: 'per 100 ml', servingSize: 330 });
  });

  it('use USDA for North American products', async () => {
    world.settings.USDA_API_KEY = 'fake-usda-key';
    expect((await find('648436330652')).data.candidate).toMatchObject({ source: 'USDA', name: 'MILK DRINK' });
  });

  it('say so when nothing is known, and refuse what is not a barcode', async () => {
    expect((await find('96385074')).data).toEqual({ barcode: '96385074', food: null, candidate: null });
    expect(await find('12345')).toMatchObject({ status: 400, error: { code: 'invalid_barcode' } });
  });
});

describe('nutrition reports', () => {
  const entry = (date: string, calories: number, protein: number) => ({ date, calories, protein, carbs: 0, fat: 0 });
  const goal = (effectiveFrom: string, calories: number) => ({ effectiveFrom, calories, protein: 150, carbs: 0, fat: 0 });

  it('average only the days with food, against the targets of each day', () => {
    const days = nutritionDays(
      '2026-02-01',
      '2026-02-05',
      [entry('2026-02-01', 1000, 100), entry('2026-02-01', 900, 60), entry('2026-02-03', 3000, 90), entry('2026-02-05', 2100, 150)],
      [goal('2026-02-03', 2200), goal('2026-01-01', 2000)],
      [{ date: '2026-02-01', waterMl: 2000 }, { date: '2026-02-02', waterMl: 3000 }],
    );
    expect(days.map((d) => [d.calories, d.target?.calories])).toEqual([
      [1900, 2000], [0, 2000], [3000, 2200], [0, 2200], [2100, 2200],
    ]);
    expect(summarizeNutrition(days)).toEqual({
      days: 5,
      loggedDays: 3,
      average: { calories: 2333.3, protein: 133.3, carbs: 0, fat: 0 },
      averageWater: 2500,
      averageTarget: { calories: 2133.3, protein: 150, carbs: 0, fat: 0 },
      targetDays: 3,
      proteinDays: 2,
      calorieDays: 2,
    });
  });

  it('work with nothing logged and no targets', () => {
    const summary = summarizeNutrition(nutritionDays('2026-02-01', '2026-02-07', [], [], []));
    expect(summary).toMatchObject({ days: 7, loggedDays: 0, average: null, averageWater: null, targetDays: 0 });
  });

  it('come from Notion for up to two months', async () => {
    await create('goals', { name: 'g', effectiveFrom: '2026-01-01', calories: 2000 });
    await create('foodLog', { name: 'x', date: DATE, entryId: 'a', calories: 500 });
    await create('foodLog', { name: 'x', date: '2026-01-31', entryId: 'b', calories: 900 });
    const { data } = await call('GET', '/nutrition/report?from=2026-02-01&to=2026-02-28');
    expect(data).toHaveLength(28);
    expect(data[14]).toMatchObject({ date: DATE, calories: 500, entries: 1, target: { calories: 2000 } });
    for (const range of ['from=2026-02-02&to=2026-02-01', 'from=2026-01-01&to=2026-03-04', 'from=x&to=y', '']) {
      expect((await call('GET', `/nutrition/report?${range}`)).status).toBe(400);
    }
    expect((await call('GET', '/nutrition/report?from=2026-01-01&to=2026-03-03')).data).toHaveLength(62);
  });
});
