import { afterEach, beforeEach, vi } from 'vitest';
import { handleRequest, type Coordinator } from '../src/app.ts';
import { issueSession } from '../src/auth.ts';
import { notionConfig, type Settings } from '../src/config.ts';
import { CoordinatorLogic } from '../src/coordinator.ts';
import { Notion } from '../src/notion.ts';
import { WhoopLogic } from '../src/whoop.ts';
import { dataSources, FakeNotion, fakeOpenFoodFacts, fakeUsda, TOKEN } from './fake-notion.ts';
import { FakeWhoop } from './fake-whoop.ts';

/** A signed-in Worker with an empty stand-in Notion, fresh for every test. */
export const world = {} as {
  notion: FakeNotion;
  whoop: FakeWhoop;
  settings: Settings;
  coordinator: Coordinator;
  /** Moves the time that WHOOP's keys are checked against. */
  clock: { offset: number };
};
let token: string;

const fetcher = (async (input: string, init: RequestInit) =>
  input.startsWith('https://api.nal.usda.gov')
    ? fakeUsda(new Request(input, init))
    : input.startsWith('https://world.openfoodfacts.org')
    ? fakeOpenFoodFacts(new Request(input, init))
    : input.startsWith('https://api.prod.whoop.com')
      ? world.whoop.fetch(new Request(input, init))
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
  const storage = {
    get: async (key: string) => store.get(key),
    put: async (key: string, value: unknown) => void store.set(key, value),
  };
  const logic = new CoordinatorLogic(storage);
  world.notion = new FakeNotion();
  world.whoop = new FakeWhoop();
  world.settings = settings;
  world.clock = { offset: 0 };
  const notion = () => new Notion(notionConfig(settings), fetcher);
  const whoop = new WhoopLogic(
    storage,
    settings,
    (key, values) => logic.createOnce(notion(), key, values),
    fetcher,
    () => Date.now() + world.clock.offset,
  );
  world.coordinator = {
    takeLoginAttempt: (address) => logic.takeLoginAttempt(address),
    clearLoginAttempts: (address) => logic.clearLoginAttempts(address),
    createOnce: (key, values, by) => logic.createOnce(notion(), key, values, by),
    reports: {
      wasSent: (key) => logic.wasReportSent(key),
      markSent: (key) => logic.markReportSent(key),
    },
    whoop: {
      status: () => whoop.status(),
      connectUrl: (redirectUri) => whoop.connectUrl(redirectUri),
      finishConnecting: (code, state) => whoop.finishConnecting(code, state),
      sync: (last) => whoop.sync(notion(), last),
      disconnect: () => whoop.disconnect(),
    },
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
export const raw = (
  method: string,
  path: string,
  body?: Uint8Array<ArrayBuffer>,
  as = token,
  headers: Record<string, string> = {},
) =>
  handleRequest(
    new Request(`https://worker.test${path}`, {
      method,
      headers: { Authorization: `Bearer ${as}`, ...headers },
      body,
    }),
    { settings: world.settings, coordinator: world.coordinator, fetcher },
  );
/** Opens an address as a browser would, without being signed in. */
export const visit = (url: string) =>
  handleRequest(new Request(url), { settings: world.settings, coordinator: world.coordinator, fetcher });
export const create = async (key: string, body: object) => (await call('POST', `/data/${key}`, body)).data;
export const items = async (path: string) => (await call('GET', path)).data.items;
