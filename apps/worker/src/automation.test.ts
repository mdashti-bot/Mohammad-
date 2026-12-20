import { addDays, resources, summarize, todayInKuwait, weekStart } from '@fitness/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { create, raw, world } from '../test/harness.ts';
import { MONTHLY, PARTS } from './backup.ts';
import { finishedPeriod } from './report.ts';

const KEY = 'm'.repeat(40);
beforeEach(() => {
  world.settings.MAKE_SHARED_SECRET = KEY;
});
const encode = (body: unknown) => new TextEncoder().encode(JSON.stringify(body));
const automate = async (action: string, body: unknown = {}, key = KEY) => {
  const res = await raw('POST', `/automation/${action}`, encode(body), '', { 'X-Automation-Key': key });
  const result: any = await res.json();
  return { status: res.status, data: result.data };
};

describe('periods', () => {
  it('are always completely over', () => {
    // A Wednesday, a Monday and a Sunday.
    expect(finishedPeriod('weekly', '2026-12-23').current).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(finishedPeriod('weekly', '2026-12-21').current).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(finishedPeriod('weekly', '2026-12-20').current).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(finishedPeriod('monthly', '2027-01-01')).toEqual({
      current: { from: '2026-12-01', to: '2026-12-31' },
      previous: { from: '2026-11-01', to: '2026-11-30' },
    });
    expect(finishedPeriod('monthly', '2028-03-01').current.to).toBe('2028-02-29');
  });
});

describe('automation key', () => {
  it('is needed for every action', async () => {
    for (const action of ['report', 'report-sent', 'backup', 'backup-part', 'nothing']) {
      expect((await automate(action, {}, 'wrong')).status).toBe(401);
    }
    expect((await automate('nothing')).status).toBe(404);
  });
});

describe('automation key in Authorization', () => {
  it('works for automation only', async () => {
    for (const path of ['/automation/backup', '/dashboard']) {
      const status = (await raw('POST', path, encode({}), KEY)).status;
      expect(status).toBe(path === '/dashboard' ? 401 : 200);
    }
    expect((await raw('POST', '/automation/backup', encode({}), 'wrong')).status).toBe(401);
  });
});

describe('reports', () => {
  const last = addDays(weekStart(todayInKuwait()), -7);

  it('cover the finished week, compared with the one before', async () => {
    const press = await create('exercises', { name: 'Press', arabicName: 'ضغط الصدر', muscleGroup: 'Chest' });
    const workout = (date: string, weightKg: number) =>
      create('sessions', {
        name: 'Push',
        date,
        status: 'Completed',
        entryId: date,
        summary: JSON.stringify(
          summarize([{ exercise: press.id, equipment: null, setType: 'Working', weightKg, reps: 10 }]),
        ),
      });
    await workout(addDays(last, -7), 50);
    await workout(last, 60);
    await workout(addDays(last, 2), 60);
    // This week is not over, so it is left out.
    await workout(addDays(last, 7), 100);
    await create('goals', { name: 'g', effectiveFrom: '2026-01-01', calories: 2000, protein: 150 });
    await create('foodLog', { name: 'a', date: last, entryId: 'a', calories: 2100, protein: 160 });
    await create('foodLog', { name: 'b', date: addDays(last, 1), entryId: 'b', calories: 1900, protein: 100 });
    await create('measurements', { name: 'x', date: last, weightKg: 80.4 });
    await create('measurements', { name: 'y', date: addDays(last, -7), weightKg: 81.1 });
    await create('days', { name: 'd', date: last, sleepHours: 7.5, energy: 4 });

    const { data } = await automate('report', { kind: 'weekly' });
    expect(data).toMatchObject({ key: `weekly:${last}`, send: true });
    expect(data.text).toContain('أيام التمرين: 2 من 3 (الأسبوع السابق: 1)');
    expect(data.text).toContain('إجمالي الأوزان: 1,200 كغ (+140%)');
    expect(data.text).toContain('أيام التسجيل: 2 من 7');
    expect(data.text).toContain('متوسط السعرات: 2,000 (الهدف: 2,000)');
    expect(data.text).toContain('أيام تحقيق هدف البروتين: 1 من 2');
    expect(data.text).toContain('المتوسط: 80.4 كغ (−0.7 كغ عن الأسبوع السابق)');
    expect(data.text).toContain('متوسط النوم: 7.5 ساعة');
    expect(data.text).toContain('🏆 رقم قياسي: ضغط الصدر: 60 كغ × 10');
    expect(data.text).not.toContain('100 كغ × 10');
  });

  it('work with nothing recorded', async () => {
    for (const kind of ['weekly', 'monthly']) {
      const { status, data } = await automate('report', { kind });
      expect(status).toBe(200);
      expect(data.text).toContain('لم يُسجَّل أي طعام');
      expect(data.text).not.toMatch(/NaN|undefined|null/);
    }
    expect((await automate('report', { kind: 'daily' })).status).toBe(400);
  });

  it('are sent once, but stay available until delivery is confirmed', async () => {
    const first = (await automate('report', { kind: 'weekly' })).data;
    expect((await automate('report', { kind: 'weekly' })).data.send).toBe(true);
    expect((await automate('report-sent', { key: first.key })).status).toBe(200);
    expect((await automate('report', { kind: 'weekly' })).data).toEqual({ key: first.key, send: false, text: '' });
    expect((await automate('report', { kind: 'monthly' })).data.send).toBe(true);
    expect((await automate('report-sent', { key: 'anything' })).status).toBe(400);
  });
});

describe('backups', () => {
  it('include every database', () => {
    expect([...Object.values(PARTS).flat(), ...MONTHLY].sort()).toEqual(Object.keys(resources).sort());
  });

  it('hold every row, month by month', async () => {
    const meals = ['2026-10-31', '2026-11-01', '2027-01-15'];
    for (const date of meals) await create('foodLog', { name: 'm', date, entryId: date });
    for (let i = 0; i < 105; i++) {
      await create('foods', { name: `Food ${i}`, basis: 'per 100 g', calories: 1, protein: 0, carbs: 0, fat: 0 });
    }
    const { data: plan } = await automate('backup');
    expect(plan.date).toBe(todayInKuwait());
    const names = plan.parts.map((part: any) => part.name);
    expect(names).toEqual(['library', 'history', 'undated', '2026-10', '2026-11', '2026-12', '2027-01']);
    const parts = await Promise.all(names.map(async (part: string) => (await automate('backup-part', { part })).data));
    expect(parts.flatMap((part) => part.databases.foodLog ?? []).map((row: any) => row.date).sort()).toEqual(meals);
    expect(parts[0].databases.foods).toHaveLength(105);
  });

  it('work while empty, and refuse unknown parts', async () => {
    expect((await automate('backup')).data.parts).toHaveLength(3);
    for (const part of ['2026-13', 'toString', 5]) expect((await automate('backup-part', { part })).status).toBe(400);
  });
});
