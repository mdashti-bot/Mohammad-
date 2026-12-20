import { addDays, todayInKuwait } from '@fitness/shared';
import { describe, expect, it } from 'vitest';
import { WHOOP_ID, WHOOP_SECRET } from '../test/fake-whoop.ts';
import { call, create, items, raw, visit, world } from '../test/harness.ts';

const today = todayInKuwait();
const configure = () => {
  world.settings.WHOOP_CLIENT_ID = WHOOP_ID;
  world.settings.WHOOP_CLIENT_SECRET = WHOOP_SECRET;
  world.settings.WEBSITE_URL = 'https://site.test/app/';
};
async function connect() {
  configure();
  const { url } = (await call('POST', '/whoop/connect')).data;
  const approved = await world.whoop.fetch(new Request(url));
  return visit(approved.headers.get('Location')!);
}
const sync = (body: object = {}) => call('POST', '/whoop/sync', body);

describe('recovery check-in', () => {
  it('works without WHOOP, one row a day, keeping what is not sent', async () => {
    await call('POST', '/recovery', { date: today, sleepHours: 7.5, soreness: 2, energy: 4, restDay: true });
    await call('POST', '/recovery', { date: today, soreness: 3, energy: null });
    expect(await items('/data/days')).toHaveLength(1);
    const [day] = (await call('GET', '/recovery')).data;
    expect(day).toMatchObject({
      date: today,
      sleepHours: 7.5,
      sleepFrom: 'manual',
      soreness: 3,
      energy: null,
      restDay: true,
    });
    expect(day.whoop.recovery).toBeNull();
  });

  it('rejects values off the scale', async () => {
    const { status, error } = await call('POST', '/recovery', { date: today, soreness: 6, sleepHours: 25 });
    expect(status).toBe(422);
    expect(Object.keys(error.fields).sort()).toEqual(['sleepHours', 'soreness']);
  });
});

describe('connecting WHOOP', () => {
  it('stays quietly off until it is set up', async () => {
    expect((await call('GET', '/whoop/status')).data).toEqual({
      configured: false,
      connected: false,
      lastSync: null,
    });
    expect((await call('POST', '/whoop/connect')).error.code).toBe('whoop_not_configured');
    expect((await sync()).data.status).toBe('not_connected');
    expect(world.whoop.calls).toEqual([]);
  });

  it('asks for read-only access and returns to the website', async () => {
    configure();
    const url = new URL((await call('POST', '/whoop/connect')).data.url);
    expect(url.origin + url.pathname).toBe('https://api.prod.whoop.com/oauth/oauth2/auth');
    expect(url.searchParams.get('scope')).toBe('offline read:recovery read:cycles read:sleep read:workout');
    expect(url.searchParams.get('redirect_uri')).toBe('https://worker.test/whoop/callback');
    expect(url.href).not.toContain(WHOOP_SECRET);
    const back = await connect();
    expect(back.status).toBe(302);
    expect(back.headers.get('Location')).toBe('https://site.test/app/?whoop=connected');
    expect((await call('GET', '/whoop/status')).data.connected).toBe(true);
  });

  it('ignores answers nobody asked for, and repeats of real ones', async () => {
    const failed = 'https://site.test/app/?whoop=failed';
    configure();
    const forged = await visit('https://worker.test/whoop/callback?code=x&state=y');
    expect(forged.headers.get('Location')).toBe(failed);
    const { url } = (await call('POST', '/whoop/connect')).data;
    const location = (await world.whoop.fetch(new Request(url))).headers.get('Location')!;
    await visit(location);
    expect((await visit(location)).headers.get('Location')).toBe(failed);
    expect((await visit('https://worker.test/whoop/callback?error=access_denied')).headers.get('Location')).toBe(
      failed,
    );
  });

  it('never sends the keys to the website', async () => {
    await connect();
    const answers = [await call('GET', '/whoop/status'), await sync()].map((r) => JSON.stringify(r));
    for (const key of [world.whoop.access, world.whoop.refresh, WHOOP_SECRET]) {
      expect(key).not.toBe('');
      for (const answer of answers) expect(answer).not.toContain(key);
    }
  });

  it('disconnects at WHOOP too', async () => {
    await connect();
    expect((await call('POST', '/whoop/disconnect')).status).toBe(200);
    expect(world.whoop.revoked).toBe(true);
    expect((await call('GET', '/whoop/status')).data.connected).toBe(false);
  });
});

describe('syncing WHOOP', () => {
  it('copies a night to the day it ends on, with every measurement', async () => {
    await connect();
    world.whoop.addNight(today, 0);
    expect((await sync()).data).toEqual({ status: 'synced', created: 3, updated: 0 });
    const [day] = await items('/data/days');
    expect(day).toMatchObject({
      date: today,
      dayStrain: 11.3,
      caloriesBurned: 2500,
      averageHr: 68,
      maxHr: 152,
      whoopCycleId: '1000',
    });
    const [sleep] = await items('/data/sleep');
    expect(sleep).toMatchObject({ date: today, lightMin: 220, deepMin: 90, remMin: 110, awakeMin: 30, nap: false });
    expect((await items('/data/recovery'))[0]).toMatchObject({
      recovery: 62,
      hrvMs: 61.8,
      restingHr: 54,
      spo2: 96.4,
      skinTempC: 33.7,
      day: [day.id],
      sleep: [sleep.id],
    });
    const [joined] = (await call('GET', '/recovery')).data;
    expect(joined).toMatchObject({ sleepHours: 7, sleepFrom: 'whoop', whoop: { recovery: 62, strain: 11.3 } });
  });

  it('changes nothing when repeated, and shares one run between simultaneous requests', async () => {
    await connect();
    for (let n = 0; n < 3; n++) world.whoop.addNight(addDays(today, -n), n);
    const run = () => world.coordinator.whoop.sync();
    expect((await Promise.all([run(), run()])).map((r) => r.created)).toEqual([9, 9]);
    expect(world.whoop.calls.filter((c) => c.endsWith('/cycle'))).toHaveLength(1);
    expect((await sync()).data).toMatchObject({ created: 0, updated: 0 });
    expect(await items('/data/days')).toHaveLength(3);
  });

  it('fills in a night that was not scored yet', async () => {
    await connect();
    world.whoop.addNight(today, 0, false);
    await sync();
    expect((await items('/data/recovery'))[0]).toMatchObject({ recovery: null, scoreState: 'Pending' });
    world.whoop.cycles = [];
    world.whoop.sleeps = [];
    world.whoop.recoveries = [];
    world.whoop.addNight(today, 0);
    expect((await sync()).data).toMatchObject({ created: 0, updated: 3 });
    expect((await items('/data/recovery'))[0]).toMatchObject({ recovery: 62, scoreState: 'Scored' });
  });

  it('keeps the check-in made by hand', async () => {
    await connect();
    await call('POST', '/recovery', { date: today, soreness: 4, sleepHours: 6, notes: 'Late night' });
    world.whoop.addNight(today, 0);
    await sync();
    const [day] = (await call('GET', '/recovery')).data;
    expect(day).toMatchObject({ soreness: 4, notes: 'Late night', sleepHours: 7, sleepFrom: 'whoop' });
  });

  it('adds heart data to a workout logged at the same time, and to no other', async () => {
    await connect();
    const at = (time: string) => new Date(`${today}T${time}:00+03:00`).toISOString();
    const session = (name: string, from: string, to: string) =>
      create('sessions', { name, date: today, entryId: name, startedAt: at(from), endedAt: at(to) });
    await session('Push A', '18:00', '19:05');
    await session('Earlier', '10:00', '11:00');
    world.whoop.addWorkout(at('18:02'), at('19:00'), 1);
    expect((await sync()).data).toMatchObject({ updated: 1 });
    const rows = await items('/data/sessions');
    expect(rows.find((r: any) => r.name === 'Push A')).toMatchObject({
      workoutStrain: 8.2,
      averageHr: 121,
      caloriesBurned: 350,
    });
    expect(rows.find((r: any) => r.name === 'Earlier').whoopWorkoutId).toBeNull();
  });

  it('reaches earlier days in steps, and refuses nonsense', async () => {
    await connect();
    for (let n = 0; n < 8; n++) world.whoop.addNight(addDays(today, -n), n);
    await sync({ last: addDays(today, -3) });
    const dates = (await items('/data/days')).map((d: any) => d.date);
    expect(dates).toEqual([addDays(today, -3), addDays(today, -4), addDays(today, -5)]);
    expect((await sync({ last: 'yesterday' })).status).toBe(400);
  });

  it('renews an expired key once, however many calls need it', async () => {
    await connect();
    world.whoop.addNight(today, 0);
    world.clock.offset = 2 * 60 * 60 * 1000;
    await Promise.all([sync(), sync({ last: addDays(today, -3) })]);
    expect(world.whoop.renewals).toBe(1);
  });

  it('asks to reconnect when WHOOP has cancelled access, and records the failure', async () => {
    await connect();
    world.whoop.access = world.whoop.refresh = 'changed';
    expect((await sync()).error.code).toBe('whoop_not_connected');
    const status = (await call('GET', '/whoop/status')).data;
    expect(status).toMatchObject({ connected: false, lastSync: { ok: false } });
  });
});

describe('automation', () => {
  const automated = (key?: string) =>
    raw('POST', '/automation/whoop-sync', undefined, '', key === undefined ? {} : { 'X-Automation-Key': key });

  it('needs its own key, and accepts nothing while none is set', async () => {
    expect((await automated('')).status).toBe(401);
    expect((await automated('undefined')).status).toBe(401);
    world.settings.MAKE_SHARED_SECRET = 'm'.repeat(40);
    expect((await automated()).status).toBe(401);
    expect((await automated('wrong')).status).toBe(401);
    const { data } = await (await automated('m'.repeat(40))).json<any>();
    expect(data.status).toBe('not_connected');
  });

  it('opens nothing else', async () => {
    world.settings.MAKE_SHARED_SECRET = 'm'.repeat(40);
    const res = await raw('GET', '/recovery', undefined, '', { 'X-Automation-Key': 'm'.repeat(40) });
    expect(res.status).toBe(401);
  });
});
