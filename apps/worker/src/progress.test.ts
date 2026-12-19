import {
  comparePeriods,
  exerciseHistories,
  parseSummary,
  setsPerMuscle,
  summarize,
  todayInKuwait,
  totalsFor,
  weeklyAverages,
  weeklyVolume,
  weekStart,
  type FinishedWorkout,
} from '@fitness/shared';
import { describe, expect, it } from 'vitest';
import { call, create, items, raw, world } from '../test/harness.ts';

const set = (weightKg: number, reps: number, extra: object = {}) => ({
  exercise: 'bench',
  equipment: 'barbell' as string | null,
  setType: 'Working',
  weightKg,
  reps,
  ...extra,
});
const workout = (date: string, ...sets: ReturnType<typeof set>[]): FinishedWorkout => ({
  id: date,
  date,
  name: 'Push A',
  summary: summarize(sets),
});

describe('summaries', () => {
  it('adds up the bench press example, leaving the warm-up out', () => {
    const sets = [set(20, 15, { setType: 'Warm-up' }), set(50, 12), set(55, 10), set(60, 8)];
    expect(summarize(sets)).toEqual([
      {
        exercise: 'bench',
        equipment: 'barbell',
        sets: 3,
        reps: 30,
        volume: 1630,
        topWeight: 60,
        topReps: 8,
        best1rm: 76,
      },
    ]);
  });

  it('keeps equipment apart and handles bodyweight', () => {
    const result = summarize([set(60, 8), set(80, 8, { equipment: 'machine' }), set(0, 12, { equipment: null })]);
    expect(result.map((s) => [s.equipment, s.topWeight, s.topReps])).toEqual([
      ['barbell', 60, 8],
      ['machine', 80, 8],
      [null, 0, 12],
    ]);
  });

  it('survives a round trip, and rejects damaged text', () => {
    const summary = summarize([set(60, 8)]);
    expect(parseSummary(JSON.stringify(summary))).toEqual(summary);
    expect(parseSummary('[]')).toEqual([]);
    for (const text of [null, '', '{', '{}', '[{"exercise":"x"}]']) expect(parseSummary(text)).toBeNull();
  });
});

describe('periods', () => {
  it('compares part of a week or month with the same days before', () => {
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(comparePeriods('week', '2026-12-16')).toEqual({
      current: { from: '2026-12-14', to: '2026-12-16' },
      previous: { from: '2026-12-07', to: '2026-12-09' },
    });
    expect(comparePeriods('month', '2026-03-31')).toEqual({
      current: { from: '2026-03-01', to: '2026-03-31' },
      previous: { from: '2026-02-01', to: '2026-02-28' },
    });
    expect(comparePeriods('month', '2026-01-05').previous).toEqual({ from: '2025-12-01', to: '2025-12-05' });
  });

  it('uses equal, touching windows for longer periods', () => {
    const { current, previous } = comparePeriods('quarter', '2026-12-20');
    expect(current).toEqual({ from: '2026-09-21', to: '2026-12-20' });
    expect(previous).toEqual({ from: '2026-06-22', to: '2026-09-20' });
  });
});

describe('progress', () => {
  const workouts = [
    workout('2026-12-08', set(50, 10)),
    workout('2026-12-15', set(60, 8), set(60, 6)),
    workout('2026-12-17', set(100, 10, { equipment: 'machine' }), set(60, 8)),
    { id: 'x', date: '2026-12-16', name: 'No summary', summary: null },
  ];

  it('totals a range and each week', () => {
    expect(totalsFor(workouts, { from: '2026-12-14', to: '2026-12-20' })).toEqual({
      workouts: 3,
      sets: 4,
      reps: 32,
      volume: 2320,
    });
    const weeks = weeklyVolume(workouts, { from: '2026-12-01', to: '2026-12-20' });
    expect(weeks.map((w) => [w.week, w.volume])).toEqual([
      ['2026-11-30', 0],
      ['2026-12-07', 500],
      ['2026-12-14', 2320],
    ]);
  });

  it('finds records separately for each piece of equipment, and keeps the first of a tie', () => {
    const histories = exerciseHistories(workouts);
    const barbell = histories.find((h) => h.equipment === 'barbell')!;
    expect(barbell.entries.map((e) => e.date)).toEqual(['2026-12-08', '2026-12-15', '2026-12-17']);
    expect(barbell.heaviest).toEqual({ date: '2026-12-15', weight: 60, reps: 8 });
    expect(barbell.best1rm).toEqual({ date: '2026-12-15', value: 76 });
    expect(barbell.mostReps).toEqual({ date: '2026-12-08', reps: 10 });
    expect(histories.find((h) => h.equipment === 'machine')!.heaviest.weight).toBe(100);
  });

  it('counts sets per muscle group', () => {
    const range = { from: '2026-12-01', to: '2026-12-31' };
    expect(setsPerMuscle(workouts, range, () => 'Chest')).toEqual([{ muscle: 'Chest', sets: 5 }]);
    expect(setsPerMuscle(workouts, range, () => undefined)).toEqual([]);
  });

  it('averages body weight by week, skipping weeks without any', () => {
    const entries = [
      { date: '2026-12-14', value: 81 },
      { date: '2026-12-20', value: 80 },
      { date: '2026-12-01', value: 82.4 },
    ];
    expect(weeklyAverages(entries)).toEqual([
      { week: '2026-11-30', value: 82.4, count: 1 },
      { week: '2026-12-14', value: 80.5, count: 2 },
    ]);
  });
});

describe('workout history', () => {
  it('lists finished workouts and rebuilds a missing summary from the sets', async () => {
    const date = todayInKuwait();
    const exercise = await create('exercises', { name: 'Press', muscleGroup: 'Chest' });
    const session = await create('sessions', { name: 'A', date, status: 'Completed', entryId: 's' });
    await create('sessions', { name: 'Open', date, status: 'In progress', entryId: 'o' });
    for (const [n, completed] of [[1, true], [2, false]] as const) {
      await create('sets', {
        name: 'x', date, entryId: `e${n}`, session: [session.id], exercise: [exercise.id],
        setType: 'Working', weightKg: 60, reps: 8, completed,
      });
    }
    expect((await call('GET', '/progress')).data).toEqual([{ id: session.id, date, name: 'A', summary: null }]);
    const rebuilt = (await call('POST', '/progress/rebuild', { session: session.id })).data;
    expect(rebuilt.summary).toMatchObject([{ exercise: exercise.id, sets: 1, volume: 480 }]);
    expect((await call('GET', '/progress')).data[0].summary).toEqual(rebuilt.summary);
    expect((await call('POST', '/progress/rebuild', {})).status).toBe(400);
  });
});

describe('body measurements', () => {
  it('keeps one row a day, adding new values to it', async () => {
    const first = await call('POST', '/body', { date: '2026-12-20', weightKg: 80.4 });
    expect(first).toMatchObject({ status: 200, data: { name: '2026-12-20', weightKg: 80.4, photos: [] } });
    const second = await call('POST', '/body', { date: '2026-12-20', waistCm: 85, weightKg: 80.1 });
    expect(second.data).toMatchObject({ id: first.data.id, weightKg: 80.1, waistCm: 85 });
    expect((await call('GET', '/body')).data).toHaveLength(1);
    expect((await call('POST', '/body', { date: '2026-12-20' })).status).toBe(400);
    expect((await call('POST', '/body', { date: '2026-12-20', weightKg: 5 })).status).toBe(422);
  });
});

describe('progress photos', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  const path = '/body/photo?date=2026-12-20&view=front';
  const photo = (id: string, name: string) => `/body/photo?id=${id}&name=${encodeURIComponent(name)}`;

  it('are stored, shown only to the owner, and removed one at a time', async () => {
    const first = await raw('POST', path, jpeg);
    const { data } = await first.json<any>();
    await raw('POST', '/body/photo?date=2026-12-20&view=side', new Uint8Array([...jpeg, 9]));
    const [row] = await items('/data/measurements');
    expect(row.id).toBe(data.id);
    expect(row.photos).toHaveLength(2);
    expect(row.photos[0]).toMatch(/^2026-12-20-front-\w+\.jpg$/);

    const shown = await raw('GET', photo(row.id, row.photos[0]));
    expect(shown.headers.get('Content-Type')).toBe('image/jpeg');
    expect(shown.headers.get('Cache-Control')).toContain('no-store');
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(jpeg);
    expect((await raw('GET', photo(row.id, row.photos[0]), undefined, '')).status).toBe(401);

    const left = (await call('DELETE', photo(row.id, row.photos[0]))).data.photos;
    expect(left).toEqual([row.photos[1]]);
    expect((await raw('GET', photo(row.id, row.photos[0]))).status).toBe(404);
  });

  it('must be JPEGs of a sensible size, on a real date', async () => {
    expect((await raw('POST', path, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).status).toBe(400);
    expect((await raw('POST', path, new Uint8Array(5 * 1024 * 1024 + 1))).status).toBe(413);
    expect((await raw('POST', '/body/photo?date=2026-02-30&view=front', jpeg)).status).toBe(400);
    expect((await raw('POST', '/body/photo?date=2026-12-20&view=x', jpeg)).status).toBe(400);
    expect(world.notion.pages).toHaveLength(0);
  });

  it('cannot be set through the ordinary record address', async () => {
    const { status } = await call('POST', '/data/measurements', { name: 'x', date: '2026-01-01', photos: ['a'] });
    expect(status).toBe(422);
  });
});
