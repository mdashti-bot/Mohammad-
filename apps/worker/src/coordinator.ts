import { resourceOf, type ResourceKey, type Values } from '@fitness/shared';
import { ApiError } from './errors.ts';
import type { Notion, Record_ } from './notion.ts';

const LOGIN_WINDOW = 15 * 60 * 1000;
const TRIES_PER_ADDRESS = 5;
const TRIES_IN_TOTAL = 100;
/** Notion's search can lag behind a new row, so recent creations are remembered this long. */
const REMEMBER = 10 * 60 * 1000;

/** Only the newest week and month are ever asked for. */
const REPORTS_KEPT = 20;

export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

export interface CreateResult {
  record: Record_;
  created: boolean;
}

type Expiring<T> = Record<string, T & { until: number }>;

const unexpired = <T>(entries: Expiring<T> = {}, now: number): Expiring<T> =>
  Object.fromEntries(Object.entries(entries).filter(([, entry]) => entry.until > now));

/** One home network shares an IPv6 prefix, so attempts are counted per prefix. */
const network = (address: string) =>
  address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;

/**
 * Work that must happen in one place: counting login attempts, and creating identified rows one at a
 * time. Runs inside a Durable Object, of which there is a single copy.
 */
export class CoordinatorLogic {
  private readonly creating = new Map<string, Promise<CreateResult>>();
  private updates: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
  ) {}

  /** Runs read-then-write steps one after another, so two requests cannot both act on an old value. */
  private exclusive<T>(step: () => Promise<T>): Promise<T> {
    const result = this.updates.then(step);
    this.updates = result.catch(() => {});
    return result;
  }

  /** Counts an attempt before the passphrase is checked. Returns seconds to wait, or 0 to go ahead. */
  takeLoginAttempt(address: string): Promise<number> {
    return this.exclusive(() => this.countAttempt(address));
  }

  private async countAttempt(address: string): Promise<number> {
    const now = this.now();
    const attempts = unexpired(await this.storage.get<Expiring<{ count: number }>>('attempts'), now);
    const key = network(address);
    const mine = attempts[key] ?? { count: 0, until: now + LOGIN_WINDOW };
    const entries = Object.values(attempts);
    const total = entries.reduce((sum, a) => sum + a.count, 0);
    const until =
      mine.count >= TRIES_PER_ADDRESS
        ? mine.until
        : total >= TRIES_IN_TOTAL
          ? Math.min(...entries.map((a) => a.until))
          : 0;
    if (until) return Math.ceil((until - now) / 1000);
    await this.storage.put('attempts', { ...attempts, [key]: { ...mine, count: mine.count + 1 } });
    return 0;
  }

  clearLoginAttempts(address: string): Promise<void> {
    return this.exclusive(async () => {
      const attempts = unexpired(
        await this.storage.get<Expiring<{ count: number }>>('attempts'),
        this.now(),
      );
      delete attempts[network(address)];
      await this.storage.put('attempts', attempts);
    });
  }

  async wasReportSent(key: string): Promise<boolean> {
    return ((await this.storage.get<string[]>('reports')) ?? []).includes(key);
  }

  markReportSent(key: string): Promise<void> {
    return this.exclusive(async () => {
      const sent = (await this.storage.get<string[]>('reports')) ?? [];
      if (!sent.includes(key)) await this.storage.put('reports', [...sent, key].slice(-REPORTS_KEPT));
    });
  }

  /** Creates a row, or returns the existing one with the same identifier. */
  async createOnce(
    notion: Notion,
    key: ResourceKey,
    values: Values,
    unique = resourceOf(key).unique,
  ): Promise<CreateResult> {
    if (!unique) throw new Error(`${key} has no unique field`);
    const identifier = String(values[unique]);
    const name = `${key}:${identifier}`;

    // A repeat that arrives meanwhile shares the outcome, including a failure, instead of queueing.
    const underway = this.creating.get(name);
    if (underway) return { record: await underway.then((r) => r.record), created: false };

    const work = (async (): Promise<CreateResult> => {
      const existing = await this.find(notion, key, unique, identifier, name);
      if (existing) return { record: existing, created: false };
      const complete = key === 'days' ? await withGoal(notion, values) : values;
      const record = await notion.create(key, complete);
      await this.remember(name, record.id);
      return { record, created: true };
    })();
    this.creating.set(name, work);
    try {
      return await work;
    } finally {
      this.creating.delete(name);
    }
  }

  private async find(
    notion: Notion,
    key: ResourceKey,
    unique: string,
    identifier: string,
    name: string,
  ): Promise<Record_ | undefined> {
    const recent = unexpired(await this.storage.get<Expiring<{ id: string }>>('recent'), this.now());
    const id = recent[name]?.id;
    if (id) {
      try {
        return await notion.get(key, id);
      } catch (error) {
        // It was deleted since; fall through and look properly.
        if (!(error instanceof ApiError) || error.code !== 'not_found') throw error;
      }
    }
    return (await notion.list(key, { where: { [unique]: identifier }, limit: 1 })).items[0];
  }

  private remember(name: string, id: string): Promise<void> {
    return this.exclusive(async () => {
      const now = this.now();
      const recent = unexpired(await this.storage.get<Expiring<{ id: string }>>('recent'), now);
      await this.storage.put('recent', { ...recent, [name]: { id, until: now + REMEMBER } });
    });
  }
}

/** Links a new day to the targets in force on that date, unless the request already chose some. */
async function withGoal(notion: Notion, values: Values): Promise<Values> {
  if (values.goal) return values;
  const goals = await notion.list('goals', { to: values.date as string, limit: 1 });
  const goal = goals.items[0];
  return goal ? { ...values, goal: [goal.id] } : values;
}
