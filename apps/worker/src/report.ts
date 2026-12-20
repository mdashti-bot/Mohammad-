import {
  addDays,
  earnedAwards,
  joinRecovery,
  summarizeNutrition,
  todayInKuwait,
  totalsFor,
  weekStart,
  type Range,
  type Row,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { ApiError } from './errors.ts';
import { weeklyGoal } from './home.ts';
import { readReport } from './meals.ts';
import type { Notion } from './notion.ts';
import { readWorkouts } from './progress.ts';

export type ReportKind = 'weekly' | 'monthly';

export interface Report {
  /** Always the same for the same period, so a report is only sent once. */
  key: string;
  /** False once this period's report has been delivered. */
  send: boolean;
  text: string;
}

const MAX_AWARDS = 10;

/** The last week or month that is completely over, and the one before it. */
export function finishedPeriod(kind: ReportKind, today: string): { current: Range; previous: Range } {
  if (kind === 'weekly') {
    const to = addDays(weekStart(today), -1);
    const from = addDays(to, -6);
    return { current: { from, to }, previous: { from: addDays(from, -7), to: addDays(to, -7) } };
  }
  const month = (to: string): Range => ({ from: `${to.slice(0, 8)}01`, to });
  const current = month(addDays(`${today.slice(0, 8)}01`, -1));
  return { current, previous: month(addDays(current.from, -1)) };
}

const number = (value: number, decimals = 0) =>
  value.toLocaleString('en-US', { maximumFractionDigits: decimals });
const signed = (value: number, decimals = 0) =>
  `${value > 0 ? '+' : value < 0 ? '−' : '±'}${number(Math.abs(value), decimals)}`;
const day = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { timeZone: 'UTC', ...options }).format(
    new Date(`${date}T00:00:00Z`),
  );
const mean = (values: (number | null | undefined)[]): number | null => {
  const known = values.filter((value): value is number => value !== null && value !== undefined);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};
const inside = <T extends { date: string | null }>(rows: T[], { from, to }: Range) =>
  rows.filter((row) => row.date !== null && row.date >= from && row.date <= to);

async function writeReport(notion: Notion, kind: ReportKind, { current, previous }: ReturnType<typeof finishedPeriod>) {
  const both = { from: previous.from, to: current.to };
  const [workouts, food, exercises, { goal }, measurements, days, recoveries, sleeps] = await Promise.all([
    readWorkouts(notion),
    // Two months at most, which also covers the longest food streak.
    readReport(notion, addDays(current.to, -61), current.to),
    notion.listAll('exercises'),
    weeklyGoal(notion),
    notion.listAll('measurements', both),
    notion.listAll('days', current),
    notion.listAll('recovery', current),
    notion.listAll('sleep', current),
  ]);
  const weekly = kind === 'weekly';
  const before = weekly ? 'الأسبوع السابق' : 'الشهر السابق';
  const sections: string[][] = [
    weekly
      ? [
          '📊 تقرير اللياقة الأسبوعي',
          `من ${day(current.from, { day: 'numeric', month: 'long' })} إلى ${day(current.to, { day: 'numeric', month: 'long', year: 'numeric' })}`,
        ]
      : ['📊 تقرير اللياقة الشهري', day(current.from, { month: 'long', year: 'numeric' })],
  ];

  const now = totalsFor(workouts, current);
  const then = totalsFor(workouts, previous);
  const trainingDays = (range: Range) => new Set(inside(workouts, range).map((workout) => workout.date)).size;
  const training = ['🏋️ التمارين'];
  training.push(
    `• أيام التمرين: ${trainingDays(current)}${weekly ? ` من ${goal}` : ''} (${before}: ${trainingDays(previous)})`,
  );
  if (now.sets > 0) {
    const change = then.volume > 0 ? ` (${signed(((now.volume - then.volume) / then.volume) * 100)}%)` : '';
    training.push(`• المجموعات: ${number(now.sets)}`);
    if (now.volume > 0) training.push(`• إجمالي الأوزان: ${number(now.volume)} كغ${change}`);
  }
  sections.push(training);

  const eaten = summarizeNutrition(inside(food, current));
  const nutrition = ['🍽️ التغذية'];
  if (eaten.average) {
    const target = (value: number | undefined) => (value ? ` (الهدف: ${number(value)})` : '');
    nutrition.push(
      `• أيام التسجيل: ${eaten.loggedDays} من ${eaten.days}`,
      `• متوسط السعرات: ${number(eaten.average.calories)}${target(eaten.averageTarget?.calories)}`,
      `• متوسط البروتين: ${number(eaten.average.protein)} غ${target(eaten.averageTarget?.protein)}`,
    );
    if (eaten.targetDays > 0) {
      nutrition.push(`• أيام تحقيق هدف البروتين: ${eaten.proteinDays} من ${eaten.targetDays}`);
    }
  } else nutrition.push('• لم يُسجَّل أي طعام.');
  if (eaten.averageWater) nutrition.push(`• متوسط الماء: ${number(eaten.averageWater)} مل`);
  sections.push(nutrition);

  const weights = measurements as Row<'measurements'>[];
  const weight = mean(inside(weights, current).map((row) => row.weightKg));
  if (weight !== null) {
    const earlier = mean(inside(weights, previous).map((row) => row.weightKg));
    const change = earlier === null ? '' : ` (${signed(weight - earlier, 1)} كغ عن ${before})`;
    sections.push(['⚖️ الوزن', `• المتوسط: ${number(weight, 1)} كغ${change}`]);
  }

  const felt = joinRecovery(days as Row<'days'>[], recoveries as Row<'recovery'>[], sleeps as Row<'sleep'>[]);
  const recovery = ['😴 التعافي'];
  const add = (label: string, value: number | null, unit: string, decimals = 1) => {
    if (value !== null) recovery.push(`• ${label}: ${number(value, decimals)}${unit}`);
  };
  add('متوسط النوم', mean(felt.map((item) => item.sleepHours)), ' ساعة');
  add('تعافي WHOOP', mean(felt.map((item) => item.whoop.recovery)), '%', 0);
  add('الطاقة', mean(felt.map((item) => item.energy)), ' من 5');
  add('الإرهاق', mean(felt.map((item) => item.fatigue)), ' من 5');
  if (recovery.length > 1) sections.push(recovery);

  const exerciseOf = new Map((exercises as Row<'exercises'>[]).map((row) => [row.id, row]));
  const awards = inside(
    earnedAwards({
      workouts,
      weeklyGoal: goal,
      nutrition: food,
      names: (id) => {
        const name = exerciseOf.get(id)?.name ?? 'تمرين';
        return { name, arabicName: exerciseOf.get(id)?.arabicName ?? name };
      },
    }),
    current,
  );
  if (awards.length > 0) {
    const shown = awards.slice(-MAX_AWARDS).reverse();
    const icon = (type: string) => (type === 'Personal record' ? '🏆 رقم قياسي: ' : '🏅 ');
    const more = awards.length - shown.length;
    sections.push([
      '✨ الإنجازات',
      ...shown.map((award) => `${icon(award.type)}${award.arabicName}`),
      ...(more > 0 ? [`وغيرها: ${more}`] : []),
    ]);
  }
  return sections.map((lines) => lines.join('\n')).join('\n\n');
}

export async function makeReport(notion: Notion, coordinator: Coordinator, body: unknown): Promise<Report> {
  const kind = (body as { kind?: unknown } | null)?.kind;
  if (kind !== 'weekly' && kind !== 'monthly') {
    throw new ApiError(400, 'bad_request', 'Ask for a weekly or monthly report.');
  }
  const period = finishedPeriod(kind, todayInKuwait());
  const key = `${kind}:${period.current.from}`;
  if (await coordinator.reports.wasSent(key)) return { key, send: false, text: '' };
  return { key, send: true, text: await writeReport(notion, kind, period) };
}

/** Called after delivery, so a report that failed on the way can still be sent. */
export async function reportSent(coordinator: Coordinator, body: unknown): Promise<{ key: string }> {
  const key = (body as { key?: unknown } | null)?.key;
  if (typeof key !== 'string' || !/^(weekly|monthly):\d{4}-\d{2}-\d{2}$/.test(key)) {
    throw new ApiError(400, 'bad_request', 'Say which report.');
  }
  await coordinator.reports.markSent(key);
  return { key };
}
