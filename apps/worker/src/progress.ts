import {
  addDays,
  parseSummary,
  resourceOf,
  summarize,
  todayInKuwait,
  type FinishedWorkout,
  type Measurement,
  type Resource,
  type WorkoutSession,
  type WorkoutSet,
} from '@fitness/shared';
import type { Coordinator } from './app.ts';
import { isDate, isId, parseValues } from './convert.ts';
import { ApiError } from './errors.ts';
import type { Notion } from './notion.ts';

/** Two years, so that a year can be compared with the one before. */
const HISTORY_DAYS = 2 * 365;
/** Notion's limit for one file on its free plan. */
const MAX_PHOTO = 5 * 1024 * 1024;
const VIEWS = ['front', 'side', 'back'];

const since = () => addDays(todayInKuwait(), -HISTORY_DAYS);

export async function readWorkouts(notion: Notion): Promise<FinishedWorkout[]> {
  const sessions = await notion.listAll('sessions', { where: { status: 'Completed' }, from: since() }, 8);
  return (sessions as WorkoutSession[]).flatMap((session) =>
    session.date
      ? [
          {
            id: session.id,
            date: session.date,
            name: session.name ?? '',
            summary: parseSummary(session.summary),
          },
        ]
      : [],
  );
}

/** Works a workout's summary out again from its sets, for example after editing them in Notion. */
export async function rebuildSummary(notion: Notion, body: unknown): Promise<FinishedWorkout> {
  const id = (body as { session?: unknown } | null)?.session;
  if (!isId(id)) throw new ApiError(400, 'bad_request', 'Say which workout.');
  const sets = (await notion.listAll('sets', { where: { session: id } })) as WorkoutSet[];
  const summary = summarize(
    sets
      .filter((set) => set.completed)
      .map((set) => ({
        ...set,
        exercise: set.exercise[0] ?? '',
        equipment: set.equipment[0] ?? null,
      })),
  );
  const session = (await notion.update('sessions', id, {
    summary: JSON.stringify(summary),
  })) as WorkoutSession;
  return { id: session.id, date: session.date ?? '', name: session.name ?? '', summary };
}

export const readBody = async (notion: Notion): Promise<Measurement[]> =>
  (await notion.listAll('measurements', { from: since() }, 8)) as Measurement[];

const { name: _name, photos: _photos, ...measured } = resourceOf('measurements').fields;
const bodyInput: Resource = { title: 'Measurements', fields: measured };

/** Saves measurements for a day, adding to what that day already has. */
export async function saveBody(
  notion: Notion,
  coordinator: Coordinator,
  body: unknown,
): Promise<Measurement> {
  const { date, ...values } = parseValues(bodyInput, body, false);
  if (Object.keys(values).length === 0) throw new ApiError(400, 'bad_request', 'Nothing to save.');
  const { record, created } = await coordinator.createOnce('measurements', { name: date!, date: date!, ...values });
  return (created ? record : await notion.update('measurements', record.id, values)) as Measurement;
}

/** Adds a progress photo to a day. The website has already shrunk it and removed its location. */
export async function addPhoto(
  notion: Notion,
  coordinator: Coordinator,
  request: Request,
  params: URLSearchParams,
): Promise<Measurement> {
  const date = params.get('date');
  const view = params.get('view') ?? '';
  if (!isDate(date) || !VIEWS.includes(view)) {
    throw new ApiError(400, 'bad_request', 'Say the date and the view.');
  }
  const tooLarge = new ApiError(413, 'bad_request', 'The photo is too large.');
  if (Number(request.headers.get('Content-Length')) > MAX_PHOTO) throw tooLarge;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_PHOTO) throw tooLarge;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new ApiError(400, 'bad_request', 'The photo must be a JPEG.');
  }
  const { record } = await coordinator.createOnce('measurements', { name: date, date });
  const name = `${date}-${view}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  return (await notion.addFile('measurements', record.id, 'photos', name, bytes)) as Measurement;
}

/** Fetches a photo through the Worker, because Notion's own links are public while they last. */
export async function readPhoto(notion: Notion, params: URLSearchParams): Promise<Response> {
  const id = params.get('id');
  if (!isId(id)) throw new ApiError(404, 'not_found', 'That record does not exist.');
  const file = await notion.readFile('measurements', id, 'photos', params.get('name') ?? '');
  return new Response(file.body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function removePhoto(notion: Notion, params: URLSearchParams): Promise<Measurement> {
  const id = params.get('id');
  if (!isId(id)) throw new ApiError(404, 'not_found', 'That record does not exist.');
  return (await notion.removeFile('measurements', id, 'photos', params.get('name') ?? '')) as Measurement;
}
