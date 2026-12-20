import {
  addDays,
  resourceOf,
  todayInKuwait,
  type FieldValue,
  type ResourceKey,
  type Values,
  type WhoopStatus,
  type WhoopSyncResult,
  type WorkoutSession,
} from '@fitness/shared';
import type { Settings } from './config.ts';
import type { CreateResult, Storage } from './coordinator.ts';
import { ApiError } from './errors.ts';
import type { Notion, Record_ } from './notion.ts';

/** WHOOP API v2: https://developer.whoop.com/api */

const SCOPES = 'offline read:recovery read:cycles read:sleep read:workout';
const CONNECT_WINDOW = 10 * 60 * 1000;
/** Renews a little early, so a key does not run out halfway through a sync. */
const EARLY = 2 * 60 * 1000;
const TIMEOUT_MS = 15_000;
const PAGE = 25;
const MAX_PAGES = 3;
/** Days handled per sync. Cloudflare's free plan limits how many calls one request may make. */
export const WINDOW_DAYS = 3;
const HOUR = 60 * 60 * 1000;

interface Tokens {
  access: string;
  refresh: string;
  expiresAt: number;
}
interface Pending {
  state: string;
  redirectUri: string;
  until: number;
}

type ScoreState = 'SCORED' | 'PENDING_SCORE' | 'UNSCORABLE';
interface Cycle {
  id: number;
  start: string;
  score_state: ScoreState;
  score?: { strain: number; kilojoule: number; average_heart_rate: number; max_heart_rate: number };
}
interface Recovery {
  cycle_id: number;
  sleep_id: string;
  score_state: ScoreState;
  score?: {
    recovery_score: number;
    resting_heart_rate: number;
    hrv_rmssd_milli: number;
    spo2_percentage?: number;
    skin_temp_celsius?: number;
  };
}
interface Sleep {
  id: string;
  cycle_id: number;
  start: string;
  end: string;
  nap: boolean;
  score_state: ScoreState;
  score?: {
    stage_summary: {
      total_awake_time_milli: number;
      total_light_sleep_time_milli: number;
      total_slow_wave_sleep_time_milli: number;
      total_rem_sleep_time_milli: number;
    };
    sleep_performance_percentage?: number;
    sleep_consistency_percentage?: number;
    sleep_efficiency_percentage?: number;
  };
}
interface Workout {
  id: string;
  start: string;
  end: string;
  score_state: ScoreState;
  score?: { strain: number; average_heart_rate: number; kilojoule: number };
}

const states = { SCORED: 'Scored', PENDING_SCORE: 'Pending', UNSCORABLE: 'Unscorable' };
const round = (value: number | undefined, decimals = 0): number | null =>
  value === undefined || !Number.isFinite(value) ? null : Number(value.toFixed(decimals));
const minutes = (milliseconds: number | undefined) =>
  milliseconds === undefined ? null : round(milliseconds / 60_000);
const calories = (kilojoules: number | undefined) =>
  kilojoules === undefined ? null : round(kilojoules / 4.184);
const kuwaitDay = (time: string | number) => todayInKuwait(new Date(time));

const unavailable = (retryAfter?: number) =>
  new ApiError(503, 'whoop_unavailable', 'WHOOP is not available right now.', { retryAfter });
const notConnected = () => new ApiError(409, 'whoop_not_connected', 'WHOOP is not connected.');

/** True if Notion already holds these values. Unknown new values never replace known ones. */
function changes(key: ResourceKey, row: Record_, values: Values): Values {
  const { fields } = resourceOf(key);
  const same = (name: string, value: FieldValue) => {
    const current = row[name];
    if (fields[name]?.kind === 'datetime') {
      return Date.parse(String(current)) === Date.parse(String(value));
    }
    if (Array.isArray(value)) {
      return Array.isArray(current) && value.every((id) => current.includes(id));
    }
    return current === value;
  };
  return Object.fromEntries(
    Object.entries(values).filter(([name, value]) => value !== null && !same(name, value)),
  );
}

/**
 * Everything that needs WHOOP's keys. It runs in the Durable Object, because each renewal cancels the
 * previous key: two renewals at once would disconnect the account.
 */
export class WhoopLogic {
  private renewing: Promise<Tokens> | null = null;
  private syncing = new Map<string, Promise<WhoopSyncResult>>();

  constructor(
    private readonly storage: Storage,
    private readonly settings: Settings,
    private readonly createOnce: (key: ResourceKey, values: Values) => Promise<CreateResult>,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
    private readonly now: () => number = Date.now,
  ) {}

  private get base(): string {
    return this.settings.WHOOP_API_BASE || 'https://api.prod.whoop.com';
  }

  private keys() {
    const { WHOOP_CLIENT_ID: id, WHOOP_CLIENT_SECRET: secret } = this.settings;
    if (!id || !secret) throw new ApiError(503, 'whoop_not_configured', 'WHOOP is not set up yet.');
    return { client_id: id, client_secret: secret };
  }

  async status(): Promise<WhoopStatus> {
    const { WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET } = this.settings;
    return {
      configured: Boolean(WHOOP_CLIENT_ID && WHOOP_CLIENT_SECRET),
      connected: Boolean(await this.storage.get<Tokens | null>('whoop')),
      lastSync: (await this.storage.get<WhoopStatus['lastSync']>('whoopSync')) ?? null,
    };
  }

  /** The address where the owner allows access. Its one-time code ties the answer to this request. */
  async connectUrl(redirectUri: string): Promise<string> {
    const { client_id } = this.keys();
    const state = crypto.randomUUID().replaceAll('-', '');
    const pending: Pending = { state, redirectUri, until: this.now() + CONNECT_WINDOW };
    await this.storage.put('whoopPending', pending);
    const query = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: redirectUri,
      scope: SCOPES,
      state,
    });
    return `${this.base}/oauth/oauth2/auth?${query}`;
  }

  async finishConnecting(code: string, state: string): Promise<void> {
    const pending = await this.storage.get<Pending | null>('whoopPending');
    if (!pending || pending.until < this.now() || pending.state !== state) {
      throw new ApiError(400, 'bad_request', 'This connection request has expired.');
    }
    await this.storage.put('whoopPending', null);
    await this.requestTokens({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
    });
  }

  private async requestTokens(grant: Record<string, string>): Promise<Tokens> {
    const body = new URLSearchParams({ ...grant, ...this.keys() });
    let res: Response;
    try {
      res = await this.fetcher(`${this.base}/oauth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw unavailable();
    }
    if (!res.ok) {
      console.warn(JSON.stringify({ event: 'whoop_token_error', status: res.status }));
      if (res.status >= 500 || res.status === 429) throw unavailable();
      // WHOOP no longer accepts this key, so only a new connection can help.
      await this.storage.put('whoop', null);
      throw notConnected();
    }
    const data = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
    const tokens: Tokens = {
      access: data.access_token,
      refresh: data.refresh_token,
      expiresAt: this.now() + data.expires_in * 1000,
    };
    await this.storage.put('whoop', tokens);
    return tokens;
  }

  private async tokens(renew = false): Promise<Tokens> {
    const tokens = await this.storage.get<Tokens | null>('whoop');
    if (!tokens) throw notConnected();
    if (!renew && tokens.expiresAt - EARLY > this.now()) return tokens;
    this.renewing ??= this.requestTokens({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh,
      scope: 'offline',
    }).finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  private async request(path: string, method = 'GET'): Promise<Response> {
    for (const renew of [false, true]) {
      const { access } = await this.tokens(renew);
      let res: Response;
      try {
        res = await this.fetcher(`${this.base}/developer/v2/${path}`, {
          method,
          headers: { Authorization: `Bearer ${access}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw unavailable();
      }
      if (res.ok) return res;
      console.warn(JSON.stringify({ event: 'whoop_error', status: res.status }));
      if (res.status !== 401) throw unavailable(Number(res.headers.get('Retry-After')) || undefined);
    }
    throw notConnected();
  }

  private async collection<T>(path: string, start: string, end: string): Promise<T[]> {
    const records: T[] = [];
    let next: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ limit: String(PAGE), start, end, ...(next && { nextToken: next }) });
      const res = await this.request(`${path}?${query}`);
      const body = (await res.json()) as { records?: T[]; next_token?: string | null };
      records.push(...(body.records ?? []));
      if (!body.next_token) break;
      next = body.next_token;
    }
    return records;
  }

  async disconnect(): Promise<void> {
    try {
      await this.request('user/access', 'DELETE');
    } catch (error) {
      // Forgetting the keys here ends access from this side even if WHOOP cannot be told.
      if (!(error instanceof ApiError)) throw error;
    }
    await this.storage.put('whoop', null);
    await this.storage.put('whoopSync', null);
  }

  /** Copies the days up to and including `last` into Notion. Running it again changes nothing. */
  sync(notion: Notion, last = kuwaitDay(this.now())): Promise<WhoopSyncResult> {
    let work = this.syncing.get(last);
    if (!work) {
      work = this.runSync(notion, last).finally(() => this.syncing.delete(last));
      this.syncing.set(last, work);
    }
    return work;
  }

  private async runSync(notion: Notion, last: string): Promise<WhoopSyncResult> {
    const { configured, connected } = await this.status();
    if (!configured || !connected) return { status: 'not_connected', created: 0, updated: 0 };
    const record = (ok: boolean) =>
      this.storage.put('whoopSync', { at: new Date(this.now()).toISOString(), ok });
    try {
      const result = await this.copy(notion, addDays(last, 1 - WINDOW_DAYS), last);
      await record(true);
      console.log(JSON.stringify({ event: 'whoop_sync', ...result }));
      return result;
    } catch (error) {
      await record(false);
      throw error;
    }
  }

  private async copy(notion: Notion, from: string, to: string): Promise<WhoopSyncResult> {
    const inWindow = (date: string) => date >= from && date <= to;
    // A night belongs to the day it ends, so it may start on the evening before the window.
    const start = new Date(Date.parse(`${from}T00:00:00+03:00`) - 12 * HOUR).toISOString();
    const end = new Date(Date.parse(`${to}T00:00:00+03:00`) + 24 * HOUR).toISOString();
    const [cycles, recoveries, sleeps, workouts] = [
      await this.collection<Cycle>('cycle', start, end),
      await this.collection<Recovery>('recovery', start, end),
      await this.collection<Sleep>('activity/sleep', start, end),
      await this.collection<Workout>('activity/workout', start, end),
    ];
    const [days, oldRecoveries, oldSleeps, sessions] = await Promise.all([
      notion.listAll('days', { from, to }),
      notion.listAll('recovery', { from, to }),
      notion.listAll('sleep', { from, to }),
      notion.listAll('sessions', { from, to }),
    ]);

    let created = 0;
    let updated = 0;
    const save = async (key: ResourceKey, row: Record_ | undefined, values: Values): Promise<string> => {
      let existing = row;
      if (!existing) {
        const result = await this.createOnce(key, values);
        if (result.created) {
          created++;
          return result.record.id;
        }
        existing = result.record;
      }
      const changed = changes(key, existing, values);
      delete changed[resourceOf(key).unique ?? ''];
      if (Object.keys(changed).length > 0) {
        await notion.update(key, existing.id, changed);
        updated++;
      }
      return existing.id;
    };
    const dayIds = new Map(days.map((day) => [day.date as string, day.id]));
    const dayId = async (date: string): Promise<string> => {
      const id = dayIds.get(date) ?? (await save('days', undefined, { name: date, date }));
      dayIds.set(date, id);
      return id;
    };

    const nightOf = new Map(sleeps.filter((s) => !s.nap).map((s) => [s.cycle_id, kuwaitDay(s.end)]));
    // Without a night's sleep, a cycle starting in the evening is taken to be the next day's.
    const cycleDate = (cycle: Cycle) =>
      nightOf.get(cycle.id) ?? kuwaitDay(Date.parse(cycle.start) + 12 * HOUR);
    const dateOfCycle = new Map(cycles.map((cycle) => [cycle.id, cycleDate(cycle)]));

    for (const cycle of cycles) {
      const date = cycleDate(cycle);
      if (!inWindow(date)) continue;
      const row = days.find((day) => day.date === date);
      const id = await save('days', row, {
        name: date,
        date,
        dayStrain: round(cycle.score?.strain, 1),
        caloriesBurned: calories(cycle.score?.kilojoule),
        averageHr: round(cycle.score?.average_heart_rate),
        maxHr: round(cycle.score?.max_heart_rate),
        whoopCycleId: String(cycle.id),
      });
      dayIds.set(date, id);
    }

    const sleepIds = new Map<string, string>();
    for (const sleep of sleeps) {
      const date = kuwaitDay(sleep.end);
      if (!inWindow(date)) continue;
      const stages = sleep.score?.stage_summary;
      const id = await save(
        'sleep',
        oldSleeps.find((old) => old.whoopSleepId === sleep.id),
        {
          name: `${sleep.nap ? 'Nap' : 'Sleep'} ${date}`,
          date,
          day: [await dayId(date)],
          start: sleep.start,
          end: sleep.end,
          performance: round(sleep.score?.sleep_performance_percentage),
          efficiency: round(sleep.score?.sleep_efficiency_percentage, 1),
          consistency: round(sleep.score?.sleep_consistency_percentage),
          lightMin: minutes(stages?.total_light_sleep_time_milli),
          deepMin: minutes(stages?.total_slow_wave_sleep_time_milli),
          remMin: minutes(stages?.total_rem_sleep_time_milli),
          awakeMin: minutes(stages?.total_awake_time_milli),
          nap: sleep.nap,
          scoreState: states[sleep.score_state],
          whoopSleepId: sleep.id,
        },
      );
      sleepIds.set(sleep.id, id);
    }

    for (const recovery of recoveries) {
      const date = nightOf.get(recovery.cycle_id) ?? dateOfCycle.get(recovery.cycle_id);
      if (!date || !inWindow(date)) continue;
      const cycleId = String(recovery.cycle_id);
      const sleepId = sleepIds.get(recovery.sleep_id);
      await save(
        'recovery',
        oldRecoveries.find((old) => old.whoopCycleId === cycleId),
        {
          name: `Recovery ${date}`,
          date,
          day: [await dayId(date)],
          ...(sleepId && { sleep: [sleepId] }),
          recovery: round(recovery.score?.recovery_score),
          hrvMs: round(recovery.score?.hrv_rmssd_milli, 1),
          restingHr: round(recovery.score?.resting_heart_rate),
          spo2: round(recovery.score?.spo2_percentage, 1),
          skinTempC: round(recovery.score?.skin_temp_celsius, 1),
          scoreState: states[recovery.score_state],
          whoopCycleId: cycleId,
        },
      );
    }

    // Strength workouts logged here get the heart data WHOOP recorded at the same time.
    for (const session of sessions as (WorkoutSession & Record_)[]) {
      if (!session.startedAt) continue;
      const began = Date.parse(session.startedAt);
      const ended = session.endedAt ? Date.parse(session.endedAt) : began + 3 * HOUR;
      const overlap = (w: Workout) =>
        Math.min(ended, Date.parse(w.end)) - Math.max(began, Date.parse(w.start));
      const match = workouts
        .filter((w) => w.score && overlap(w) > 0)
        .sort((a, b) => overlap(b) - overlap(a))[0];
      if (!match?.score) continue;
      await save('sessions', session, {
        workoutStrain: round(match.score.strain, 1),
        averageHr: round(match.score.average_heart_rate),
        caloriesBurned: calories(match.score.kilojoule),
        whoopWorkoutId: match.id,
      });
    }
    return { status: 'synced', created, updated };
  }
}
