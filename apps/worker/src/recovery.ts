import {
  addDays,
  joinRecovery,
  resourceOf,
  todayInKuwait,
  type RecoveryDay,
  type Resource,
  type Row,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { parseValues } from './convert.ts';
import type { Notion } from './notion.ts';

const HISTORY_DAYS = 365;

export async function readRecovery(notion: Notion): Promise<RecoveryDay[]> {
  const range = { from: addDays(todayInKuwait(), -HISTORY_DAYS) };
  const [days, recoveries, sleeps] = await Promise.all([
    notion.listAll('days', range),
    notion.listAll('recovery', range),
    notion.listAll('sleep', range),
  ]);
  return joinRecovery(days as Row<'days'>[], recoveries as Row<'recovery'>[], sleeps as Row<'sleep'>[]);
}

const { date, sleepHours, sleepQuality, soreness, fatigue, energy, restDay, notes } =
  resourceOf('days').fields;
const checkInInput: Resource = {
  title: 'Check-in',
  fields: {
    date: date!,
    sleepHours: sleepHours!,
    sleepQuality: sleepQuality!,
    soreness: soreness!,
    fatigue: fatigue!,
    energy: energy!,
    restDay: restDay!,
    notes: notes!,
  },
};

/** Saves how a day felt. Values that are not sent keep what they had. */
export async function checkIn(
  notion: Notion,
  coordinator: Coordinator,
  body: unknown,
): Promise<{ date: string }> {
  const { date: day, ...values } = parseValues(checkInInput, body, false);
  const { record } = await coordinator.createOnce('days', { name: day!, date: day! });
  if (Object.keys(values).length > 0) await notion.update('days', record.id, values);
  return { date: day as string };
}
