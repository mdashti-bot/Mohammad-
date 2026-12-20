import {
  addDays,
  currentDayStreak,
  currentWeekStreak,
  earnedAwards,
  nutritionDays,
  reachedProtein,
  summarize,
  todayInKuwait,
  wasLogged,
  weekStart,
  type FinishedWorkout,
} from '@fitness/shared';
import { describe, expect, it } from 'vitest';
import { call, create, items } from '../test/harness.ts';

const lift = (weightKg: number, reps: number, equipment: string | null = 'bar', exercise = 'bench') => ({
  exercise, equipment, setType: 'Working', weightKg, reps,
});
const workout = (date: string, ...sets: ReturnType<typeof lift>[]): FinishedWorkout => ({
  id: `w-${date}`, date, name: 'Push A', summary: summarize(sets),
});
const names = () => ({ name: 'Bench', arabicName: 'صدر' });
const awards = (workouts: FinishedWorkout[], weeklyGoal = 3, nutrition = [] as ReturnType<typeof nutritionDays>) =>
  earnedAwards({ workouts, weeklyGoal, nutrition, names });
const ofType = (list: ReturnType<typeof awards>, type: string) => list.filter((a) => a.type === type);

describe('personal records', () => {
  it('need an earlier workout to beat, and more weight than every one of them', () => {
    const records = ofType(
      awards([
        workout('2026-01-05', lift(60, 8)),
        workout('2026-01-12', lift(60, 10)),
        workout('2026-01-19', lift(65, 6)),
        workout('2026-01-26', lift(62.5, 8)),
        workout('2026-02-02', lift(67.5, 5)),
      ]),
      'Personal record',
    );
    expect(records.map((r) => [r.date, r.value])).toEqual([['2026-01-19', 65], ['2026-02-02', 67.5]]);
    expect(records[0]).toMatchObject({
      key: 'record:bench:bar:2026-01-19',
      name: 'Bench: 65 kg × 6',
      arabicName: 'صدر: 65 كغ × 6',
      session: 'w-2026-01-19',
    });
  });

  it('never compare different equipment, and use reps for bodyweight', () => {
    const list = [
      workout('2026-01-05', lift(60, 8), lift(0, 6, null, 'pull-up')),
      workout('2026-01-12', lift(100, 8, 'machine'), lift(0, 8, null, 'pull-up')),
    ];
    expect(ofType(awards(list), 'Personal record').map((r) => [r.name, r.unit])).toEqual([['Bench: 8 reps', 'reps']]);
  });
});

describe('workout goals', () => {
  // 2026-01-05 is a Monday.
  const week = (monday: string, count: number) =>
    Array.from({ length: count }, (_, i) => workout(addDays(monday, i)));

  it('reward a week once enough different days are done', () => {
    const list = [...week('2026-01-05', 3), workout('2026-01-07'), ...week('2026-01-12', 2)];
    const weeks = ofType(awards(list), 'Weekly workout goal');
    expect(weeks.map((a) => [a.key, a.date])).toEqual([['week:2026-01-05', '2026-01-07']]);
  });

  it('reward weeks in a row, and start again after a gap', () => {
    const list = ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-09', '2026-02-16'].flatMap((m) =>
      week(m, 3),
    );
    expect(ofType(awards(list), 'Workout streak').map((a) => [a.key, a.date])).toEqual([
      ['week-streak:2:2026-01-05', '2026-01-14'],
      ['week-streak:4:2026-01-05', '2026-01-28'],
      ['week-streak:2:2026-02-09', '2026-02-18'],
    ]);
  });

  it('reward busy months', () => {
    const list = Array.from({ length: 13 }, (_, i) => workout(addDays('2026-01-01', i * 2)));
    expect(ofType(awards(list), 'Monthly achievement').map((a) => [a.value, a.date])).toEqual([
      [8, '2026-01-15'],
      [12, '2026-01-23'],
    ]);
  });

  it('count the current streak without losing it midweek', () => {
    const list = [...week('2026-01-05', 3), ...week('2026-01-12', 3), ...week('2026-01-19', 1)];
    expect(currentWeekStreak(list, 3, '2026-01-20')).toBe(2);
    expect(currentWeekStreak([...list, ...week('2026-01-20', 2)], 3, '2026-01-21')).toBe(3);
    expect(currentWeekStreak(list, 3, '2026-01-27')).toBe(0);
  });
});

describe('food streaks', () => {
  const days = (from: string, proteins: (number | null)[]) =>
    nutritionDays(
      from,
      addDays(from, proteins.length - 1),
      proteins.flatMap((protein, i) =>
        protein === null ? [] : [{ date: addDays(from, i), calories: 1, protein, carbs: 0, fat: 0 }],
      ),
      [{ effectiveFrom: '2025-01-01', calories: 2000, protein: 150, carbs: 0, fat: 0 }],
      [],
    );

  it('reward logging and protein separately', () => {
    const list = awards([], 3, days('2026-01-01', [null, 150, 160, 90, 155, 150, 151, 170, null]));
    expect(list.map((a) => [a.key, a.date])).toEqual([
      ['logged:3:2026-01-02', '2026-01-04'],
      ['protein:3:2026-01-05', '2026-01-07'],
      ['logged:7:2026-01-02', '2026-01-08'],
    ]);
  });

  it('do not reward a run whose beginning is out of sight, which would repeat every day', () => {
    expect(awards([], 3, days('2026-01-01', [150, 150, 150, 150]))).toEqual([]);
  });

  it('count up to today, which may still be empty', () => {
    const list = days('2026-01-01', [null, 150, 150, 100, null]);
    expect(currentDayStreak(list, wasLogged, '2026-01-05')).toBe(3);
    expect(currentDayStreak(list, reachedProtein, '2026-01-05')).toBe(0);
    expect(currentDayStreak(list, wasLogged, '2026-01-04')).toBe(3);
  });
});

const today = todayInKuwait();
const finished = (date: string, kg: number, exercise: string) =>
  create('sessions', {
    name: 'Push A',
    date,
    status: 'Completed',
    entryId: `s-${date}`,
    summary: JSON.stringify(summarize([lift(kg, 8, null, exercise)])),
  });

describe('saving awards', () => {
  it('saves each one once, a few at a time, newest first', async () => {
    const press = await create('exercises', { name: 'Press', arabicName: 'ضغط', muscleGroup: 'Chest' });
    for (let i = 0; i < 12; i++) await finished(addDays(today, -12 + i), 50 + i, press.id);
    const check = async () => (await call('POST', '/awards/check')).data;
    const first = await check();
    expect(first.created).toHaveLength(8);
    expect(first.created[0].dateEarned >= first.created[7].dateEarned).toBe(true);
    let last = first;
    while (last.remaining > 0) last = await check();
    const saved = await items('/data/achievements?limit=100');
    expect(new Set(saved.map((a: any) => a.entryId)).size).toBe(saved.length);
    expect(saved.filter((a: any) => a.type === 'Personal record')).toHaveLength(11);
    expect(saved.find((a: any) => a.type === 'Personal record')).toMatchObject({ unit: 'kg', exercise: [press.id] });
    expect((await check()).created).toEqual([]);
  });

  it('works with nothing recorded', async () => {
    expect((await call('POST', '/awards/check')).data).toEqual({
      created: [],
      remaining: 0,
      streaks: { weeks: 0, logged: 0, protein: 0 },
    });
  });
});

describe('home screen', () => {
  it('is empty but complete before anything is recorded', async () => {
    const { status, data } = await call('GET', '/dashboard');
    expect(status).toBe(200);
    expect(data).toMatchObject({
      date: today,
      workout: { planned: null, active: null, done: null },
      week: { goal: 3, workoutDates: [], streak: 0 },
      weight: null,
      recovery: null,
      awards: [],
    });
    expect(data.nutrition.at(-1)).toMatchObject({ date: today, calories: 0, target: null });
    expect(data.nutrition[0].date).toBe(weekStart(today));
  });

  it('brings the day together', async () => {
    const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' });
    await create('programs', { name: 'Today’s day', weekday });
    await create('goals', { name: 'g', effectiveFrom: '2026-01-01', calories: 2000, protein: 150 });
    await create('foodLog', { name: 'x', date: today, entryId: 'a', calories: 500, protein: 40 });
    await call('POST', '/body', { date: today, weightKg: 80 });
    await call('POST', '/body', { date: addDays(today, -7), weightKg: 81 });
    await call('POST', '/recovery', { date: addDays(today, -1), sleepHours: 7 });
    await create('sessions', { name: 'Started', date: today, status: 'In progress', entryId: 'i' });
    await finished(today, 50, 'x');
    const { data } = await call('GET', '/dashboard');
    expect(data.nutrition.at(-1)).toMatchObject({ calories: 500, target: { calories: 2000 } });
    expect(data.workout).toEqual({ planned: 'Today’s day', active: 'Started', done: 'Push A' });
    expect(data.week.workoutDates).toEqual([today]);
    expect(data.weight).toEqual({ average: 80, change: -1 });
    expect(data.recovery).toMatchObject({ date: addDays(today, -1), sleepHours: 7 });
  });

  it('uses the weekly goal the owner chose, kept in one profile row', async () => {
    expect((await call('POST', '/goals/weekly', { weeklyWorkoutGoal: 5 })).data).toEqual({ goal: 5 });
    await call('POST', '/goals/weekly', { weeklyWorkoutGoal: 4 });
    expect(await items('/data/profile')).toHaveLength(1);
    expect((await call('GET', '/goals/weekly')).data).toEqual({ goal: 4 });
    expect((await call('GET', '/dashboard')).data.week.goal).toBe(4);
    expect((await call('POST', '/goals/weekly', { weeklyWorkoutGoal: 8 })).status).toBe(422);
  });
});
