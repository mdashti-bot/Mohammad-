/**
 * A stand-in for WHOOP, following its published API description. It approves every connection, and
 * like WHOOP it cancels both old keys when one is renewed.
 */
import { addDays, todayInKuwait } from '@fitness/shared';

export const WHOOP_ID = 'fake-whoop-id';
export const WHOOP_SECRET = 'fake-whoop-secret';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const MINUTE = 60_000;
const uuid = (n: number, kind: number) =>
  `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Item {
  start: string;
  [key: string]: unknown;
}

export class FakeWhoop {
  readonly codes = new Map<string, string>();
  access = '';
  refresh = '';
  renewals = 0;
  revoked = false;
  readonly calls: string[] = [];
  cycles: Item[] = [];
  recoveries: Item[] = [];
  sleeps: Item[] = [];
  workouts: Item[] = [];

  /** Adds a night ending at 06:30 Kuwait time on a date, and the cycle and recovery that go with it. */
  addNight(date: string, n: number, scored = true): void {
    const wake = Date.parse(`${date}T06:30:00+03:00`);
    const start = new Date(wake - 450 * MINUTE).toISOString();
    const id = 1000 + n;
    const score_state = scored ? 'SCORED' : 'PENDING_SCORE';
    const wave = Math.sin(n);
    this.cycles.push({
      id,
      start,
      score_state,
      ...(scored && {
        score: {
          strain: 11.26 + 4 * wave,
          kilojoule: 10_460 + 900 * wave,
          average_heart_rate: 68,
          max_heart_rate: 152,
        },
      }),
    });
    this.sleeps.push({
      id: uuid(n, 1),
      cycle_id: id,
      start,
      end: new Date(wake).toISOString(),
      nap: false,
      score_state,
      ...(scored && {
        score: {
          stage_summary: {
            total_in_bed_time_milli: 450 * MINUTE,
            total_awake_time_milli: 30 * MINUTE,
            total_light_sleep_time_milli: (220 + Math.round(20 * wave)) * MINUTE,
            total_slow_wave_sleep_time_milli: 90 * MINUTE,
            total_rem_sleep_time_milli: 110 * MINUTE,
          },
          sleep_performance_percentage: 88 + Math.round(6 * wave),
          sleep_consistency_percentage: 74,
          sleep_efficiency_percentage: 93.33,
        },
      }),
    });
    this.recoveries.push({
      start,
      cycle_id: id,
      sleep_id: uuid(n, 1),
      score_state,
      ...(scored && {
        score: {
          user_calibrating: false,
          recovery_score: 62 + Math.round(25 * wave),
          resting_heart_rate: 54,
          hrv_rmssd_milli: 61.813 + 9 * wave,
          spo2_percentage: 96.4,
          skin_temp_celsius: 33.7,
        },
      }),
    });
  }

  addWorkout(start: string, end: string, n: number): void {
    this.workouts.push({
      id: uuid(n, 2),
      start,
      end,
      sport_name: 'weightlifting',
      score_state: 'SCORED',
      score: { strain: 8.24, average_heart_rate: 121, max_heart_rate: 158, kilojoule: 1464.4 },
    });
  }

  readonly fetch = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    this.calls.push(`${request.method} ${url.pathname}`);
    if (url.pathname === '/oauth/oauth2/auth') {
      const code = crypto.randomUUID();
      const back = url.searchParams.get('redirect_uri')!;
      this.codes.set(code, back);
      const query = new URLSearchParams({ code, state: url.searchParams.get('state')! });
      return new Response(null, { status: 302, headers: { Location: `${back}?${query}` } });
    }
    if (url.pathname === '/oauth/oauth2/token') {
      const form = new URLSearchParams(await request.text());
      if (form.get('client_id') !== WHOOP_ID || form.get('client_secret') !== WHOOP_SECRET) {
        return reply(401, { error: 'invalid_client' });
      }
      if (form.get('grant_type') === 'authorization_code') {
        const code = form.get('code') ?? '';
        if (this.codes.get(code) !== form.get('redirect_uri')) return reply(400, { error: 'invalid_grant' });
        this.codes.delete(code);
      } else {
        if (!this.refresh || form.get('refresh_token') !== this.refresh) {
          return reply(400, { error: 'invalid_grant' });
        }
        this.renewals++;
      }
      this.access = crypto.randomUUID();
      this.refresh = crypto.randomUUID();
      return reply(200, {
        access_token: this.access,
        refresh_token: this.refresh,
        expires_in: 3600,
        token_type: 'bearer',
      });
    }
    if (!this.access || request.headers.get('Authorization') !== `Bearer ${this.access}`) return reply(401, {});
    if (url.pathname === '/developer/v2/user/access' && request.method === 'DELETE') {
      this.access = this.refresh = '';
      this.revoked = true;
      return new Response(null, { status: 204 });
    }
    const items = {
      '/developer/v2/cycle': this.cycles,
      '/developer/v2/recovery': this.recoveries,
      '/developer/v2/activity/sleep': this.sleeps,
      '/developer/v2/activity/workout': this.workouts,
    }[url.pathname];
    if (!items) return reply(404, {});
    const limit = Number(url.searchParams.get('limit') ?? 10);
    if (limit > 25) return reply(400, {});
    const from = url.searchParams.get('start') ?? '';
    const to = url.searchParams.get('end') ?? '9';
    const found = items.filter((i) => i.start >= from && i.start < to).sort((a, b) => (a.start < b.start ? 1 : -1));
    const at = Number(url.searchParams.get('nextToken') ?? 0);
    const more = at + limit < found.length;
    return reply(200, { records: found.slice(at, at + limit), ...(more && { next_token: String(at + limit) }) });
  };
}

/** Sample nights for trying the website by hand. */
export function sampleWhoop(): FakeWhoop {
  const whoop = new FakeWhoop();
  for (let n = 0; n < 40; n++) whoop.addNight(addDays(todayInKuwait(), -n), n);
  return whoop;
}
