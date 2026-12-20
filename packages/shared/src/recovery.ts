import type { Row } from './schema.ts';

/** How one day went: the owner's own check-in, joined with WHOOP's measurements where there are any. */
export interface RecoveryDay {
  date: string;
  sleepHours: number | null;
  /** WHOOP's sleep wins over hours entered by hand. */
  sleepFrom: 'whoop' | 'manual' | null;
  sleepQuality: number | null;
  soreness: number | null;
  fatigue: number | null;
  energy: number | null;
  restDay: boolean;
  notes: string | null;
  whoop: {
    recovery: number | null;
    hrvMs: number | null;
    restingHr: number | null;
    strain: number | null;
    caloriesBurned: number | null;
    sleepPerformance: number | null;
    lightMin: number | null;
    deepMin: number | null;
    remMin: number | null;
    awakeMin: number | null;
  };
}

export interface WhoopStatus {
  /** The app's WHOOP keys are in place. */
  configured: boolean;
  /** The owner has allowed access. */
  connected: boolean;
  lastSync: { at: string; ok: boolean } | null;
}

export interface WhoopSyncResult {
  status: 'synced' | 'not_connected';
  created: number;
  updated: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

const sleepHours = (sleep: Row<'sleep'> | undefined): number | null =>
  sleep && sleep.lightMin !== null && sleep.deepMin !== null && sleep.remMin !== null
    ? round((sleep.lightMin + sleep.deepMin + sleep.remMin) / 60)
    : null;

/** Joins the three kinds of rows by date, oldest first. Naps are not part of a night's sleep. */
export function joinRecovery(
  days: Row<'days'>[],
  recoveries: Row<'recovery'>[],
  sleeps: Row<'sleep'>[],
): RecoveryDay[] {
  const byDate = <T extends { date: string | null }>(rows: T[]) =>
    new Map(rows.flatMap((row) => (row.date ? [[row.date, row] as const] : [])));
  const dayOf = byDate(days);
  const recoveryOf = byDate(recoveries);
  const sleepOf = byDate(sleeps.filter((sleep) => !sleep.nap));
  const dates = [...new Set([...dayOf.keys(), ...recoveryOf.keys(), ...sleepOf.keys()])].sort();
  return dates.map((date) => {
    const day = dayOf.get(date);
    const recovery = recoveryOf.get(date);
    const sleep = sleepOf.get(date);
    const measured = sleepHours(sleep);
    const manual = day?.sleepHours ?? null;
    return {
      date,
      sleepHours: measured ?? manual,
      sleepFrom: measured !== null ? 'whoop' : manual !== null ? 'manual' : null,
      sleepQuality: day?.sleepQuality ?? null,
      soreness: day?.soreness ?? null,
      fatigue: day?.fatigue ?? null,
      energy: day?.energy ?? null,
      restDay: day?.restDay ?? false,
      notes: day?.notes ?? null,
      whoop: {
        recovery: recovery?.recovery ?? null,
        hrvMs: recovery?.hrvMs ?? null,
        restingHr: recovery?.restingHr ?? null,
        strain: day?.dayStrain ?? null,
        caloriesBurned: day?.caloriesBurned ?? null,
        sleepPerformance: sleep?.performance ?? null,
        lightMin: sleep?.lightMin ?? null,
        deepMin: sleep?.deepMin ?? null,
        remMin: sleep?.remMin ?? null,
        awakeMin: sleep?.awakeMin ?? null,
      },
    };
  });
}
