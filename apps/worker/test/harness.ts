import { afterEach, beforeEach, vi } from 'vitest';
import { handleRequest, type Coordinator } from '../src/app.ts';
import { issueSession } from '../src/auth.ts';
import { notionConfig, type Settings } from '../src/config.ts';
import { CoordinatorLogic } from '../src/coordinator.ts';
import { Notion } from '../src/notion.ts';
import { dataSources, FakeNotion, fakeUsda, TOKEN } from './fake-notion.ts';

/** A signed-in Worker with an empty stand-in Notion, fresh for every test. */
export const world = {} as { notion: FakeNotion; settings: Settings; coordinator: Coordinator };
let token: string;

const fetcher = (async (input: string, init: RequestInit) =>
  input.startsWith('https://api.nal.usda.gov')
    ? fakeUsda(new Request(input, init))
    : world.notion.fetch(input, init)) as typeof fetch;

beforeEach(async () => {
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  const secrets = { passphrase: 'correct horse battery', signingKey: 'k'.repeat(32) };
  const settings: Settings = {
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
  world.notion = new FakeNotion();
  world.settings = settings;
  world.coordinator = {
    takeLoginAttempt: (address) => logic.takeLoginAttempt(address),
    clearLoginAttempts: (address) => logic.clearLoginAttempts(address),
    createOnce: (key, values, by) =>
      logic.createOnce(new Notion(notionConfig(settings), fetcher), key, values, by),
  };
});
afterEach(() => vi.restoreAllMocks());

export async function call(method: string, path: string, body?: unknown) {
  const request = new Request(`https://worker.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { settings, coordinator } = world;
  const res = await handleRequest(request, { settings, coordinator, fetcher });
  const result: any = await res.json();
  return { status: res.status, data: result.data, error: result.error };
}
/** The plain response, for requests or answers that are not JSON. */
export const raw = (method: string, path: string, body?: Uint8Array<ArrayBuffer>, as = token) =>
  handleRequest(
    new Request(`https://worker.test${path}`, { method, headers: { Authorization: `Bearer ${as}` }, body }),
    { settings: world.settings, coordinator: world.coordinator, fetcher },
  );
export const create = async (key: string, body: object) => (await call('POST', `/data/${key}`, body)).data;
export const items = async (path: string) => (await call('GET', path)).data.items;
