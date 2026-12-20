import { todayInKuwait, type ResourceKey } from '@fitness/shared';
import { ApiError } from './errors.ts';
import type { ListOptions, Notion, Record_ } from './notion.ts';

/** Requests to Notion for one part, to stay within Cloudflare's limit of 50. */
const MAX_REQUESTS = 45;

/** These grow with every meal and every set, so they are split by month. */
export const MONTHLY: ResourceKey[] = ['foodLog', 'sets'];
export const PARTS: Record<string, ResourceKey[]> = {
  library: [
    'profile',
    'goals',
    'foods',
    'savedMeals',
    'recipes',
    'programs',
    'exercises',
    'equipment',
    'achievements',
  ],
  history: ['sessions', 'measurements', 'days', 'recovery', 'sleep'],
};

const nextMonth = (month: string) => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
};
const lastDay = (month: string) => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
};

/** Lists the parts of a full backup. Each is fetched on its own, because one request cannot hold them all. */
export async function planBackup(notion: Notion): Promise<{ date: string; parts: { name: string }[] }> {
  const ends = await Promise.all(
    MONTHLY.flatMap((key) =>
      [true, false].map(async (oldest) => {
        const { items } = await notion.list(key, { limit: 1, oldest, from: '1900-01-01' });
        return items[0]?.date as string | undefined;
      }),
    ),
  );
  const months = ends.flatMap((date) => (date ? [date.slice(0, 7)] : [])).sort();
  const parts = [...Object.keys(PARTS), 'undated'];
  for (let month = months[0]; month && month <= months.at(-1)!; month = nextMonth(month)) parts.push(month);
  return { date: todayInKuwait(), parts: parts.map((name) => ({ name })) };
}

export async function readBackupPart(notion: Notion, body: unknown) {
  const part = (body as { part?: unknown } | null)?.part;
  if (typeof part !== 'string') throw new ApiError(400, 'bad_request', 'Say which part.');
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(part);
  const keys = month || part === 'undated' ? MONTHLY : Object.hasOwn(PARTS, part) ? PARTS[part]! : undefined;
  if (!keys) throw new ApiError(400, 'bad_request', 'There is no such part.');
  const options: ListOptions = month
    ? { from: `${part}-01`, to: lastDay(part) }
    : part === 'undated'
      ? { undated: true }
      : {};

  let requests = 0;
  const databases: Partial<Record<ResourceKey, Record_[]>> = {};
  for (const key of keys) {
    const rows: Record_[] = [];
    let cursor: string | undefined;
    do {
      // A backup that silently leaves rows out is worse than one that fails.
      if (++requests > MAX_REQUESTS) {
        throw new ApiError(500, 'internal_error', 'This part of the backup is too large.');
      }
      const page = await notion.list(key, { ...options, cursor, limit: 100 });
      rows.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    databases[key] = rows;
  }
  return { format: 1, part, made: new Date().toISOString(), databases };
}
