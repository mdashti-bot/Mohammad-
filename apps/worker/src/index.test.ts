import type { ResourceKey } from '@fitness/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataSources, FakeNotion, TOKEN } from '../test/fake-notion.ts';
import { handleRequest, type Context } from './app.ts';
import { issueSession } from './auth.ts';
import { notionConfig, type Settings } from './config.ts';
import { CoordinatorLogic, type Storage } from './coordinator.ts';
import { Notion } from './notion.ts';

const SECRETS = { passphrase: 'correct horse battery', signingKey: 'k'.repeat(32) };
const DAY = 24 * 60 * 60 * 1000;
const UNKNOWN_ID = '11111111-1111-4111-8111-111111111111';

let notion: FakeNotion;
let settings: Settings;
let token: string;
let clock: number;

function memory(): Storage {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(map.get(key)) as T | undefined,
    put: async (key, value) => void map.set(key, structuredClone(value)),
  };
}
let logic: CoordinatorLogic;

function context(): Context {
  return {
    settings,
    fetcher: notion.fetch as typeof fetch,
    coordinator: {
      whoop: undefined as never,
      takeLoginAttempt: (address) => logic.takeLoginAttempt(address),
      clearLoginAttempts: (address) => logic.clearLoginAttempts(address),
      createOnce: (key, values) =>
        logic.createOnce(new Notion(notionConfig(settings), notion.fetch as typeof fetch), key, values),
    },
  };
}

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await handleRequest(
    new Request(`https://worker.test${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
    context(),
  );
  const result: any = res.status === 204 ? undefined : await res.json();
  return { status: res.status, headers: res.headers, data: result?.data, error: result?.error };
}

const egg = { name: 'Egg', basis: 'per 100 g', calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 };
const create = async (key: ResourceKey, body: object) => (await call('POST', `/data/${key}`, body)).data;

beforeEach(async () => {
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  clock = Date.now();
  notion = new FakeNotion();
  logic = new CoordinatorLogic(memory(), () => clock);
  settings = {
    ALLOWED_ORIGINS: 'http://localhost:5173, https://example.github.io',
    NOTION_TOKEN: TOKEN,
    NOTION_DATA_SOURCES: JSON.stringify(dataSources),
    LOGIN_PASSPHRASE: SECRETS.passphrase,
    SESSION_SIGNING_KEY: SECRETS.signingKey,
  };
  token = (await issueSession(SECRETS)).token;
});
afterEach(() => vi.restoreAllMocks());

describe('requests', () => {
  it('reports healthy without a session', async () => {
    token = '';
    expect(await call('GET', '/health')).toMatchObject({ status: 200, data: { status: 'healthy' } });
    expect((await call('POST', '/health')).status).toBe(405);
  });

  it('allows listed origins and no others', async () => {
    const from = async (Origin: string, method = 'GET') =>
      (await call(method, '/health', undefined, { Origin })).headers.get('Access-Control-Allow-Origin');
    expect(await from('https://example.github.io')).toBe('https://example.github.io');
    expect(await from('http://localhost:5173', 'OPTIONS')).toBe('http://localhost:5173');
    expect(await from('https://evil.example')).toBeNull();
  });

  it('hides internal error details', async () => {
    Object.defineProperty(settings, 'ALLOWED_ORIGINS', {
      get: () => {
        throw new Error('secret detail');
      },
    });
    const { status, error } = await call('GET', '/health');
    expect(status).toBe(500);
    expect(JSON.stringify(error)).not.toContain('secret detail');
  });

  it('never logs searches, filters or the token', async () => {
    const log = vi.mocked(console.log);
    await call('GET', '/data/foods?q=private-food');
    const output = log.mock.calls.flat().join();
    expect(output).toContain('/data/foods');
    expect(output).not.toContain('private-food');
    expect(output).not.toContain(token);
  });

  it('says when setup is unfinished without naming the setting', async () => {
    settings.NOTION_TOKEN = undefined;
    const { status, error } = await call('GET', '/data/foods');
    expect(status).toBe(503);
    expect(error.code).toBe('not_configured');
    expect(error.message).not.toContain('NOTION');
  });

  it('refuses a short passphrase or signing key', async () => {
    settings.LOGIN_PASSPHRASE = 'short';
    expect((await call('POST', '/login', { passphrase: 'short' })).status).toBe(503);
  });
});

describe('sessions', () => {
  it('signs in with the right passphrase only', async () => {
    const good = await call('POST', '/login', { passphrase: SECRETS.passphrase });
    expect(good.status).toBe(200);
    token = good.data.token;
    expect((await call('GET', '/data/foods')).status).toBe(200);
    const bad = await call('POST', '/login', { passphrase: 'wrong' });
    expect(bad).toMatchObject({ status: 401, error: { code: 'wrong_passphrase' } });
  });

  it('blocks an address after five failures, then lets it back in', async () => {
    const attempt = (passphrase: string, ip = '1.2.3.4') =>
      call('POST', '/login', { passphrase }, { 'CF-Connecting-IP': ip });
    const burst = await Promise.all(Array.from({ length: 8 }, () => attempt('wrong')));
    expect(burst.filter((r) => r.status === 401)).toHaveLength(5);
    const blocked = await attempt(SECRETS.passphrase);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(800);
    expect((await attempt(SECRETS.passphrase, '5.6.7.8')).status).toBe(200);
    clock += 15 * 60 * 1000 + 1;
    expect((await attempt(SECRETS.passphrase)).status).toBe(200);
  });

  it('limits attempts spread over many addresses', async () => {
    for (let i = 0; i < 100; i++) expect(await logic.takeLoginAttempt(`10.0.0.${i}`)).toBe(0);
    expect(await logic.takeLoginAttempt('10.0.1.1')).toBeGreaterThan(0);
  });

  it('rejects missing, altered, expired and foreign tokens', async () => {
    const valid = token;
    const [body = '', signature = ''] = valid.split('.');
    const forged = btoa(JSON.stringify({ loggedInAt: 0, expiresAt: 9e15 })).replaceAll('=', '');
    const others = [
      '',
      'abc',
      `${forged}.${signature}`,
      `${body}.${signature.slice(2)}AA`,
      (await issueSession(SECRETS, Date.now() - 8 * DAY)).token,
      (await issueSession({ ...SECRETS, signingKey: 'x'.repeat(32) })).token,
      (await issueSession({ ...SECRETS, passphrase: 'the old passphrase' })).token,
    ];
    for (token of others) expect((await call('GET', '/data/foods')).status).toBe(401);
    expect(notion.calls).toBe(0);
  });

  it('renews a session, but not past 30 days from sign-in', async () => {
    const { status, data } = await call('POST', '/session/renew');
    expect(status).toBe(200);
    expect(data.expiresAt).toBeGreaterThan(Date.now() + 6 * DAY);
    const old = Date.now() - 29 * DAY;
    token = (await issueSession(SECRETS, Date.now(), old)).token;
    expect((await call('POST', '/session/renew')).data.expiresAt).toBe(old + 30 * DAY);
  });

  it('protects every path except health and login', async () => {
    token = '';
    for (const path of ['/data/foods', `/data/foods/${UNKNOWN_ID}`, '/setup/check', '/anything']) {
      expect((await call('GET', path)).status).toBe(401);
    }
    expect((await call('POST', '/data/foods', egg)).status).toBe(401);
    expect((await call('POST', '/session/renew')).status).toBe(401);
  });
});

describe('records', () => {
  it('creates, reads, changes and lists a food', async () => {
    const created = await call('POST', '/data/foods', { ...egg, arabicName: 'بيض', favorite: true });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ ...egg, arabicName: 'بيض', favorite: true, brand: null });
    const path = `/data/foods/${created.data.id}`;
    expect((await call('PATCH', path, { calories: 150, arabicName: null })).data).toMatchObject({
      calories: 150,
      arabicName: null,
      protein: 12.6,
    });
    expect((await call('GET', path)).data.calories).toBe(150);
    expect((await call('GET', '/data/foods?q=egg&favorite=true')).data.items).toHaveLength(1);
    expect((await call('GET', '/data/foods?archived=true')).data.items).toHaveLength(0);
  });

  it('explains every invalid value and saves nothing', async () => {
    const { status, error } = await call('POST', '/data/foods', {
      name: ' ',
      basis: 'per cup',
      calories: -1,
      protein: '12',
      carbs: 1,
      surprise: true,
      constructor: 1,
    });
    expect(status).toBe(422);
    expect(Object.keys(error.fields).sort()).toEqual(
      ['name', 'basis', 'calories', 'protein', 'fat', 'surprise', 'constructor'].sort(),
    );
    expect(notion.calls).toBe(0);
  });

  it('rejects impossible dates, malformed links and calculated fields', async () => {
    const set = { name: 'x', date: '2026-02-30', session: ['nope'], exercise: [], entryId: 'a', volumeKg: 5 };
    const { error } = await call('POST', '/data/sets', set);
    expect(Object.keys(error.fields).sort()).toEqual(['date', 'exercise', 'session', 'volumeKg']);
    const url = await call('POST', '/data/exercises', {
      name: 'x',
      muscleGroup: 'Chest',
      video: 'javascript:alert(1)',
    });
    expect(url.error.fields).toHaveProperty('video');
  });

  it('rejects malformed and oversized bodies', async () => {
    expect((await call('POST', '/data/foods', '{oops')).status).toBe(400);
    expect((await call('POST', '/data/foods', '[]')).status).toBe(400);
    expect((await call('POST', '/data/foods', JSON.stringify('a'.repeat(70_000)))).status).toBe(413);
  });

  it('keeps long text and emoji intact', async () => {
    const instructions = 'ab💪'.repeat(1500);
    const { id } = await create('recipes', { name: 'Long', instructions });
    expect((await call('GET', `/data/recipes/${id}`)).data.instructions).toBe(instructions);
  });

  it('filters by date, newest first, in pages', async () => {
    for (const day of ['01', '02', '03', '04']) {
      await create('measurements', { name: day, date: `2026-03-${day}`, weightKg: 80 });
    }
    const path = '/data/measurements?from=2026-03-02&to=2026-03-04&limit=2';
    const first = (await call('GET', path)).data;
    expect(first.items.map((m: any) => m.name)).toEqual(['04', '03']);
    const second = (await call('GET', `${path}&cursor=${first.nextCursor}`)).data;
    expect(second.items.map((m: any) => m.name)).toEqual(['02']);
    expect(second.nextCursor).toBeNull();
  });

  it('rejects filters it does not understand', async () => {
    const queries = ['from=2026-13-01', 'limit=1000', 'nope=1', 'basis=cup', 'favorite=yes', 'from=2026-01-01'];
    for (const query of queries) expect((await call('GET', `/data/foods?${query}`)).status).toBe(400);
  });

  it('will not reach a record through the wrong database', async () => {
    const { id } = await create('foods', egg);
    expect((await call('GET', `/data/equipment/${id}`)).status).toBe(404);
    expect((await call('PATCH', `/data/equipment/${id}`, { name: 'Changed' })).status).toBe(404);
    expect((await call('DELETE', `/data/measurements/${id}`)).status).toBe(404);
    expect((await call('GET', `/data/foods/${id}`)).data.name).toBe('Egg');
    expect((await call('GET', `/data/foods/${UNKNOWN_ID}`)).status).toBe(404);
    expect((await call('GET', '/data/foods/..%2Fusers')).status).toBe(404);
  });

  it('deletes logs but asks for foods to be archived', async () => {
    const food = await create('foods', egg);
    expect((await call('DELETE', `/data/foods/${food.id}`)).status).toBe(405);
    const entry = await create('measurements', { name: 'x', date: '2026-01-01' });
    expect((await call('DELETE', `/data/measurements/${entry.id}`)).status).toBe(200);
    expect((await call('GET', `/data/measurements/${entry.id}`)).status).toBe(404);
  });
});

describe('duplicate prevention', () => {
  const entry = { name: 'Egg', date: '2026-01-01', amount: 30, unit: 'g', calories: 42.9, entryId: 'e-1' };

  it('creates one row when the same entry is sent many times at once', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => call('POST', '/data/foodLog', entry)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(results.map((r) => r.data.id)).size).toBe(1);
    expect(notion.pages).toHaveLength(1);
  });

  it('shares one failure between simultaneous repeats', async () => {
    notion.nextFailures.push(new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }));
    const { createOnce } = context().coordinator;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => createOnce('foodLog', entry)),
    );
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(notion.calls).toBe(1);
    expect((await call('POST', '/data/foodLog', entry)).status).toBe(201);
  });

  it('still recognises a repeat while Notion has not indexed the row', async () => {
    notion.indexLag = true;
    await call('POST', '/data/foodLog', entry);
    expect((await call('POST', '/data/foodLog', entry)).status).toBe(200);
    expect(notion.pages).toHaveLength(1);
  });

  it('recognises an old entry after its memory has passed', async () => {
    await call('POST', '/data/foodLog', entry);
    clock += DAY;
    expect((await call('POST', '/data/foodLog', entry)).status).toBe(200);
  });

  it('allows an entry again after it was deleted', async () => {
    const first = (await call('POST', '/data/foodLog', entry)).data;
    await call('DELETE', `/data/foodLog/${first.id}`);
    expect((await call('POST', '/data/foodLog', entry)).status).toBe(201);
  });

  it('keeps identifiers fixed', async () => {
    const { id } = (await call('POST', '/data/foodLog', entry)).data;
    const { error } = await call('PATCH', `/data/foodLog/${id}`, { entryId: 'e-2' });
    expect(error.fields).toHaveProperty('entryId');
  });
});

describe('days', () => {
  it('makes one row per date, linked to the targets in force that day', async () => {
    const goal = async (effectiveFrom: string) =>
      (await create('goals', { name: effectiveFrom, effectiveFrom, calories: 2000 })).id;
    await goal('2026-01-01');
    const current = await goal('2026-02-01');
    await goal('2026-03-01');
    const first = await call('POST', '/data/days', { date: '2026-02-15' });
    expect(first.status).toBe(201);
    expect(first.data).toMatchObject({ name: '2026-02-15', goal: [current] });
    const again = await call('POST', '/data/days', { date: '2026-02-15' });
    expect(again).toMatchObject({ status: 200, data: { id: first.data.id } });
  });

  it('works before any targets exist', async () => {
    expect((await create('days', { date: '2026-02-15' })).goal).toEqual([]);
  });
});

describe('when Notion struggles', () => {
  const busy = (status: number, wait = '0') =>
    new Response('{"code":"x"}', { status, headers: { 'Retry-After': wait } });
  const client = (waits: number[] = []) =>
    new Notion(notionConfig(settings), notion.fetch as typeof fetch, async (ms) => void waits.push(ms));

  it('waits as long as Notion asks, then succeeds', async () => {
    const waits: number[] = [];
    notion.nextFailures.push(busy(429, '2'), busy(429, '3'));
    await client(waits).create('foods', egg);
    expect(waits).toEqual([2000, 3000]);
    expect(notion.pages).toHaveLength(1);
  });

  it('gives up after three tries, or at once if the wait is long', async () => {
    notion.nextFailures.push(busy(429), busy(429), busy(429));
    await expect(client().list('foods')).rejects.toMatchObject({ status: 503 });
    expect(notion.calls).toBe(3);
    notion.nextFailures.push(busy(429, '60'));
    await expect(client().list('foods')).rejects.toMatchObject({ extra: { retryAfter: 60 } });
    expect(notion.calls).toBe(4);
  });

  it('never repeats a create that might have worked', async () => {
    notion.nextFailures.push(busy(502));
    await expect(client().create('foods', egg)).rejects.toMatchObject({ code: 'notion_unavailable' });
    expect(notion.calls).toBe(1);
  });

  it('treats a rejected key as unavailable, not as the visitor being signed out', async () => {
    settings.NOTION_TOKEN = 'revoked';
    expect((await call('GET', '/data/foods')).status).toBe(503);
  });
});

describe('setup check', () => {
  it('passes when the databases match', async () => {
    expect((await call('GET', '/setup/check')).data).toEqual({ ready: true, problems: [] });
  });

  it('names renamed, changed and unshared databases', async () => {
    delete notion.schemas[dataSources.foods]!['Brand'];
    notion.schemas[dataSources.sets]!['Reps'] = { type: 'rich_text' };
    delete notion.schemas[dataSources.sleep];
    const { data } = await call('GET', '/setup/check');
    expect(data.ready).toBe(false);
    expect(data.problems).toEqual([
      'Food Database: "Brand" is missing.',
      'Workout Sets: "Reps" has the wrong type.',
      'Sleep Records: database not found or not shared with the connection.',
    ]);
  });
});
