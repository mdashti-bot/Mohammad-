import { addDays, caloriesFromMacros, macrosFor, rescale, sumMacros, todayInKuwait } from '@fitness/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataSources, FakeNotion, fakeUsda, TOKEN } from '../test/fake-notion.ts';
import { handleRequest, type Coordinator } from './app.ts';
import { issueSession } from './auth.ts';
import { notionConfig, type Settings } from './config.ts';
import { CoordinatorLogic } from './coordinator.ts';
import { Notion } from './notion.ts';

const egg = { name: 'Egg', basis: 'per 100 g', calories: 143, protein: 12.6, carbs: 0.72, fat: 9.51 };
const DATE = '2026-02-15';

let notion: FakeNotion;
let settings: Settings;
let coordinator: Coordinator;
let token: string;

const fetcher = (async (input: string, init: RequestInit) =>
  input.startsWith('https://api.nal.usda.gov')
    ? fakeUsda(new Request(input, init))
    : notion.fetch(input, init)) as typeof fetch;

async function call(method: string, path: string, body?: unknown) {
  const request = new Request(`https://worker.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await handleRequest(request, { settings, coordinator, fetcher });
  const result: any = await res.json();
  return { status: res.status, data: result.data, error: result.error };
}
const create = async (key: string, body: object) => (await call('POST', `/data/${key}`, body)).data;
const items = async (path: string) => (await call('GET', path)).data.items;
const day = async (date = DATE) => (await call('GET', `/nutrition/day?date=${date}`)).data;
const entry = (food: string, extra: object = {}) => ({
  entryId: 'n-1',
  date: DATE,
  meal: 'Breakfast',
  food: [food],
  amount: 30,
  unit: 'g',
  ...extra,
});

beforeEach(async () => {
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  notion = new FakeNotion();
  const secrets = { passphrase: 'correct horse battery', signingKey: 'k'.repeat(32) };
  settings = {
    ALLOWED_ORIGINS: '',
    NOTION_TOKEN: TOKEN,
    NOTION_DATA_SOURCES: JSON.stringify(dataSources),
    LOGIN_PASSPHRASE: secrets.passphrase,
    SESSION_SIGNING_KEY: secrets.signingKey,
  };
  token = (await issueSession(secrets)).token;
  const store = new Map<string, any>();
  const logic = new CoordinatorLogic({
    get: async (key) => store.get(key),
    put: async (key, value) => void store.set(key, value),
  });
  coordinator = {
    takeLoginAttempt: (address) => logic.takeLoginAttempt(address),
    clearLoginAttempts: (address) => logic.clearLoginAttempts(address),
    createOnce: (key, values) => logic.createOnce(new Notion(notionConfig(settings), fetcher), key, values),
  };
});
afterEach(() => vi.restoreAllMocks());

describe('calculations', () => {
  it('scales, adds and rescales without drifting', () => {
    expect(macrosFor(egg, 30)).toEqual({ calories: 42.9, protein: 3.78, carbs: 0.22, fat: 2.85 });
    expect(sumMacros([macrosFor(egg, 30), { calories: 0.1, protein: null, carbs: 0.2, fat: 0 }])).toEqual({
      calories: 43,
      protein: 3.78,
      carbs: 0.42,
      fat: 2.85,
    });
    expect(rescale(macrosFor(egg, 100), 100, 50).calories).toBe(71.5);
    expect(caloriesFromMacros({ protein: 150, carbs: 200, fat: 60 })).toBe(1940);
  });

  it('uses the Kuwait calendar day', () => {
    expect(todayInKuwait(new Date('2026-01-31T20:59:00Z'))).toBe('2026-01-31');
    expect(todayInKuwait(new Date('2026-01-31T21:00:00Z'))).toBe('2026-02-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('logging food', () => {
  it('works out exactly 30 g of egg and saves it under the right day', async () => {
    const food = await create('foods', egg);
    const { status, data } = await call('POST', '/nutrition/log', entry(food.id));
    expect(status).toBe(201);
    expect(data).toMatchObject({ name: 'Egg', calories: 42.9, protein: 3.78, carbs: 0.22, fat: 2.85 });
    expect((await items('/data/days'))[0]).toMatchObject({ name: DATE, id: data.day[0] });
    expect((await day()).entries).toHaveLength(1);
  });

  it('keeps logged values when the food is corrected later', async () => {
    const food = await create('foods', egg);
    await call('POST', '/nutrition/log', entry(food.id));
    await call('PATCH', `/data/foods/${food.id}`, { calories: 500 });
    expect((await day()).entries[0].calories).toBe(42.9);
  });

  it('measures liquids in ml and by serving, and refuses the wrong unit', async () => {
    const milk = await create('foods', {
      name: 'Milk',
      basis: 'per 100 ml',
      calories: 60,
      protein: 3,
      carbs: 5,
      fat: 3,
      servingSize: 250,
    });
    const serving = await call('POST', '/nutrition/log', entry(milk.id, { amount: 2, unit: 'serving' }));
    expect(serving.data).toMatchObject({ calories: 300, amount: 2, unit: 'serving' });
    const grams = await call('POST', '/nutrition/log', entry(milk.id, { entryId: 'n-2' }));
    expect(grams.status).toBe(422);
    expect(grams.error.fields).toHaveProperty('unit');
    const solid = await create('foods', egg);
    const unsized = entry(solid.id, { entryId: 'n-3', unit: 'serving' });
    expect((await call('POST', '/nutrition/log', unsized)).status).toBe(422);
    expect((await day()).entries).toHaveLength(1);
  });

  it('checks the request before touching Notion', async () => {
    const bad = { ...entry('nope'), amount: 0, meal: 'Brunch', extra: 1 };
    const { error } = await call('POST', '/nutrition/log', bad);
    expect(Object.keys(error.fields).sort()).toEqual(['amount', 'extra', 'food', 'meal']);
    expect((await call('GET', '/nutrition/day?date=2026-02-30')).status).toBe(400);
    expect(notion.calls).toBe(0);
  });

  it('logs once however often it is sent', async () => {
    const food = await create('foods', egg);
    await Promise.all(Array.from({ length: 4 }, () => call('POST', '/nutrition/log', entry(food.id))));
    expect((await day()).entries).toHaveLength(1);
    expect(await items('/data/days')).toHaveLength(1);
  });
});

describe('reading a day', () => {
  it('reads more than one page of entries', async () => {
    for (let i = 0; i < 120; i++) {
      await create('foodLog', { name: 'x', date: DATE, entryId: `p${i}`, calories: 1 });
    }
    expect((await day()).entries).toHaveLength(120);
  });

  it('looks at empty days without creating rows', async () => {
    expect(await day()).toEqual({ date: DATE, entries: [], goal: null, waterMl: 0 });
    expect(notion.pages).toHaveLength(0);
  });

  it('sets water', async () => {
    await call('POST', '/nutrition/water', { date: DATE, waterMl: 250 });
    expect((await call('POST', '/nutrition/water', { date: DATE, waterMl: 750 })).status).toBe(200);
    expect((await day()).waterMl).toBe(750);
    expect((await call('POST', '/nutrition/water', { date: DATE, waterMl: -1 })).status).toBe(422);
  });
});

describe('targets', () => {
  const save = async (effectiveFrom: string, calories: number) => {
    const body = { effectiveFrom, calories, protein: 150, carbs: 200, fat: 60, waterMl: 3000 };
    return (await call('POST', '/nutrition/goal', body)).data;
  };
  const goalOf = async (id: string) => (await call('GET', `/data/days/${id}`)).data.goal;

  it('apply from their date, leaving earlier days alone', async () => {
    const first = await save('2026-01-01', 1800);
    const before = await create('days', { date: '2026-02-14' });
    const after = await create('days', { date: DATE });
    const second = await save(DATE, 2200);
    expect(await goalOf(before.id)).toEqual([first.id]);
    expect(await goalOf(after.id)).toEqual([second.id]);
    expect((await day('2026-02-14')).goal.calories).toBe(1800);
    expect((await day('2026-03-01')).goal.calories).toBe(2200);
  });

  it('are replaced when changed again on the same date', async () => {
    await save(DATE, 2200);
    await save(DATE, 2300);
    expect(await items('/data/goals')).toHaveLength(1);
    expect((await day()).goal.calories).toBe(2300);
  });

  it('do not disturb later targets', async () => {
    const later = await save(DATE, 2200);
    const row = await create('days', { date: DATE });
    await save('2026-02-01', 1900);
    expect(await goalOf(row.id)).toEqual([later.id]);
  });
});

describe('finding food', () => {
  it('searches both names', async () => {
    await create('foods', { ...egg, arabicName: 'بيض' });
    for (const q of ['egg', encodeURIComponent('بيض')]) {
      expect(await items(`/data/foods?q=${q}&archived=false`)).toHaveLength(1);
    }
    expect(await items('/data/foods?q=rice')).toHaveLength(0);
  });

  it('reads USDA foods, leaving out records without calories', async () => {
    settings.USDA_API_KEY = 'fake-usda-key';
    const { data } = await call('GET', '/nutrition/search?q=egg');
    expect(data.map((f: any) => f.name)).toEqual(['Egg, whole, raw, fresh', 'MILK DRINK', 'Lab record']);
    expect(data[0]).toMatchObject({ basis: 'per 100 g', calories: 143, protein: 12.6, sourceId: '171287' });
    expect(data[1]).toMatchObject({ basis: 'per 100 ml', servingSize: 180, barcode: '648436330652' });
    expect(data[2]).toMatchObject({ calories: 61, carbs: null, fat: null });
  });

  it('explains a missing or rejected USDA key', async () => {
    expect((await call('GET', '/nutrition/search?q=egg')).error.code).toBe('usda_not_configured');
    settings.USDA_API_KEY = 'wrong';
    expect((await call('GET', '/nutrition/search?q=egg')).error.code).toBe('usda_unavailable');
    expect((await call('GET', '/nutrition/search?q=e')).status).toBe(400);
  });
});
