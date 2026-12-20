import {
  isResourceKey,
  resourceOf,
  type ApiResponse,
  type Health,
  type ResourceKey,
  type Values,
  type WhoopStatus,
  type WhoopSyncResult,
} from '@fitness/shared';
import { planBackup, readBackupPart } from './backup.ts';
import { lookUpBarcode } from './barcode.ts';
import { issueSession, passphraseMatches, requireSession, sameText } from './auth.ts';
import { authSecrets, MIN_AUTOMATION_KEY, notionConfig, type Settings } from './config.ts';
import { isDate, isId, parseValues } from './convert.ts';
import type { CreateResult } from './coordinator.ts';
import { ApiError } from './errors.ts';
import { checkAwards, readDashboard, readWeeklyGoal, setWeeklyGoal } from './home.ts';
import { readReport, saveDish } from './meals.ts';
import { Notion, type ListOptions } from './notion.ts';
import { logFood, readDay, setGoal, setWater } from './nutrition.ts';
import {
  addPhoto,
  readBody,
  readPhoto,
  readWorkouts,
  rebuildSummary,
  removePhoto,
  saveBody,
} from './progress.ts';
import { checkIn, readRecovery } from './recovery.ts';
import { makeReport, reportSent } from './report.ts';
import { searchUsda } from './usda.ts';
import { addStarter, lastTimes, readLibrary, startWorkout } from './workouts.ts';

const MAX_BODY = 64 * 1024;

export interface Coordinator {
  takeLoginAttempt(address: string): Promise<number>;
  clearLoginAttempts(address: string): Promise<void>;
  /** `by` names the identifying field, where it differs from the schema's own. */
  createOnce(key: ResourceKey, values: Values, by?: string): Promise<CreateResult>;
  reports: {
    wasSent(key: string): Promise<boolean>;
    markSent(key: string): Promise<void>;
  };
  whoop: {
    status(): Promise<WhoopStatus>;
    connectUrl(redirectUri: string): Promise<string>;
    finishConnecting(code: string, state: string): Promise<void>;
    /** Copies a few days, ending with `last` or today. */
    sync(last?: string): Promise<WhoopSyncResult>;
    disconnect(): Promise<void>;
  };
}

export interface Context {
  settings: Settings;
  coordinator: Coordinator;
  fetcher?: typeof fetch;
}

interface Reply {
  data?: unknown;
  status?: number;
  /** Sent as it is, instead of JSON. */
  file?: Response;
}

function corsHeaders(request: Request, settings: Settings): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = settings.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!origin || !allowed.includes(origin)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Expose-Headers': 'Retry-After',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: ApiResponse<unknown>, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

async function readJson(request: Request): Promise<unknown> {
  const tooLarge = new ApiError(413, 'bad_request', 'The request is too large.');
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw tooLarge;
  const body = await request.text();
  if (body.length > MAX_BODY) throw tooLarge;
  try {
    return JSON.parse(body);
  } catch {
    throw new ApiError(400, 'bad_request', 'Send valid JSON.');
  }
}

function allow(request: Request, ...methods: string[]): void {
  if (!methods.includes(request.method)) {
    throw new ApiError(405, 'method_not_allowed', `Use ${methods.join(' or ')}.`, {
      allow: methods.join(', '),
    });
  }
}

async function login(request: Request, { settings, coordinator }: Context): Promise<Reply> {
  const secrets = authSecrets(settings);
  const body = (await readJson(request)) as { passphrase?: unknown } | null;
  const passphrase = body?.passphrase;
  if (typeof passphrase !== 'string' || passphrase.length > 500) {
    throw new ApiError(400, 'bad_request', 'Enter your passphrase.');
  }
  const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const retryAfter = await coordinator.takeLoginAttempt(address);
  if (retryAfter) {
    throw new ApiError(429, 'too_many_attempts', 'Too many attempts. Try again later.', { retryAfter });
  }
  if (!(await passphraseMatches(passphrase, secrets))) {
    throw new ApiError(401, 'wrong_passphrase', 'That passphrase is not right.');
  }
  await coordinator.clearLoginAttempts(address);
  return { data: await issueSession(secrets) };
}

/** Reads from, to, q, cursor and limit; any other name filters on that field. */
function listOptions(params: URLSearchParams): ListOptions {
  const options: ListOptions = {};
  const where: Record<string, string> = {};
  for (const [name, value] of params) {
    if (value.length > 200) throw new ApiError(400, 'bad_request', 'A filter value is too long.');
    if (name === 'from' || name === 'to') {
      if (!isDate(value)) throw new ApiError(400, 'bad_request', 'Dates must be YYYY-MM-DD.');
      options[name] = value;
    } else if (name === 'limit') {
      const limit = Number(value);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new ApiError(400, 'bad_request', 'The limit must be from 1 to 100.');
      }
      options.limit = limit;
    } else if (name === 'q') options.search = value;
    else if (name === 'cursor') options.cursor = value;
    else where[name] = value;
  }
  return { ...options, where };
}

async function data(
  request: Request,
  context: Context,
  key: ResourceKey,
  id: string | undefined,
  params: URLSearchParams,
): Promise<Reply> {
  const resource = resourceOf(key);
  const notion = new Notion(notionConfig(context.settings), context.fetcher);

  if (id === undefined) {
    allow(request, 'GET', 'POST');
    if (request.method === 'GET') return { data: await notion.list(key, listOptions(params)) };
    let body = await readJson(request);
    if (key === 'days' && body && typeof body === 'object' && 'date' in body) {
      body = { ...body, name: body.date };
    }
    const values = parseValues(resource, body, false);
    if (!resource.unique) return { data: await notion.create(key, values), status: 201 };
    const { record, created } = await context.coordinator.createOnce(key, values);
    return { data: record, status: created ? 201 : 200 };
  }

  if (!isId(id)) throw new ApiError(404, 'not_found', 'That record does not exist.');
  allow(request, 'GET', 'PATCH', 'DELETE');
  if (request.method === 'GET') return { data: await notion.get(key, id) };
  if (request.method === 'PATCH') {
    return { data: await notion.update(key, id, parseValues(resource, await readJson(request), true)) };
  }
  if ('archived' in resource.fields) {
    throw new ApiError(405, 'method_not_allowed', 'Archive this instead, so old logs keep their links.', {
      allow: 'GET, PATCH',
    });
  }
  await notion.trash(key, id);
  return { data: { id } };
}

async function nutrition(
  request: Request,
  context: Context,
  action: string,
  params: URLSearchParams,
): Promise<Reply> {
  const { coordinator, settings, fetcher } = context;
  if (action === 'search') {
    allow(request, 'GET');
    const query = (params.get('q') ?? '').trim();
    if (query.length < 2 || query.length > 100) {
      throw new ApiError(400, 'bad_request', 'Search for 2 to 100 characters.');
    }
    return { data: await searchUsda(settings, query, params.get('branded') === 'true', fetcher) };
  }
  const notion = new Notion(notionConfig(settings), fetcher);
  if (action === 'day') {
    allow(request, 'GET');
    const date = params.get('date');
    if (!isDate(date)) throw new ApiError(400, 'bad_request', 'Dates must be YYYY-MM-DD.');
    return { data: await readDay(notion, date) };
  }
  if (action === 'log') {
    allow(request, 'POST');
    const { record, created } = await logFood(notion, coordinator, await readJson(request));
    return { data: record, status: created ? 201 : 200 };
  }
  if (action === 'dish') {
    allow(request, 'POST');
    return { data: await saveDish(notion, await readJson(request)) };
  }
  if (action === 'barcode') {
    allow(request, 'GET');
    return { data: await lookUpBarcode(settings, notion, params.get('code') ?? '', fetcher) };
  }
  if (action === 'report') {
    allow(request, 'GET');
    return { data: await readReport(notion, params.get('from'), params.get('to')) };
  }
  if (action === 'water') {
    allow(request, 'POST');
    return { data: await setWater(notion, coordinator, await readJson(request)) };
  }
  if (action === 'goal') {
    allow(request, 'POST');
    return { data: await setGoal(notion, await readJson(request)) };
  }
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

async function workouts(
  request: Request,
  { coordinator, settings, fetcher }: Context,
  action: string,
  params: URLSearchParams,
): Promise<Reply> {
  const notion = new Notion(notionConfig(settings), fetcher);
  if (action === 'library') {
    allow(request, 'GET');
    return { data: await readLibrary(notion) };
  }
  if (action === 'last') {
    allow(request, 'GET');
    return { data: await lastTimes(notion, params.get('exercises') ?? '', params.get('session')) };
  }
  if (action === 'start') {
    allow(request, 'POST');
    const { record, created } = await startWorkout(coordinator, await readJson(request));
    return { data: record, status: created ? 201 : 200 };
  }
  if (action === 'starter') {
    allow(request, 'POST');
    return { data: await addStarter(notion, coordinator, await readJson(request)) };
  }
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

async function progress(request: Request, { settings, fetcher }: Context, action: string): Promise<Reply> {
  const notion = new Notion(notionConfig(settings), fetcher);
  if (action === '') {
    allow(request, 'GET');
    return { data: await readWorkouts(notion) };
  }
  if (action === 'rebuild') {
    allow(request, 'POST');
    return { data: await rebuildSummary(notion, await readJson(request)) };
  }
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

async function bodyRoutes(
  request: Request,
  { coordinator, settings, fetcher }: Context,
  action: string,
  params: URLSearchParams,
): Promise<Reply> {
  const notion = new Notion(notionConfig(settings), fetcher);
  if (action === '') {
    allow(request, 'GET', 'POST');
    if (request.method === 'GET') return { data: await readBody(notion) };
    return { data: await saveBody(notion, coordinator, await readJson(request)) };
  }
  if (action === 'photo') {
    allow(request, 'GET', 'POST', 'DELETE');
    if (request.method === 'GET') return { file: await readPhoto(notion, params) };
    if (request.method === 'POST') return { data: await addPhoto(notion, coordinator, request, params) };
    return { data: await removePhoto(notion, params) };
  }
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

async function whoop(
  request: Request,
  { coordinator }: Context,
  action: string,
  origin: string,
): Promise<Reply> {
  if (action === 'status') {
    allow(request, 'GET');
    return { data: await coordinator.whoop.status() };
  }
  if (action === 'connect') {
    allow(request, 'POST');
    return { data: { url: await coordinator.whoop.connectUrl(`${origin}/whoop/callback`) } };
  }
  if (action === 'sync') {
    allow(request, 'POST');
    const last = ((await readJson(request)) as { last?: unknown } | null)?.last;
    if (last !== undefined && !isDate(last)) throw new ApiError(400, 'bad_request', 'Dates must be YYYY-MM-DD.');
    return { data: await coordinator.whoop.sync(last) };
  }
  if (action === 'disconnect') {
    allow(request, 'POST');
    await coordinator.whoop.disconnect();
    return { data: {} };
  }
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

/**
 * WHOOP sends the browser here after the owner answers. There is no session to check, so the
 * one-time code from `connectUrl` proves that the owner started it.
 */
async function whoopCallback({ coordinator, settings }: Context, params: URLSearchParams): Promise<Reply> {
  let outcome = 'connected';
  try {
    await coordinator.whoop.finishConnecting(params.get('code') ?? '', params.get('state') ?? '');
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    outcome = 'failed';
  }
  if (!settings.WEBSITE_URL) return { data: { whoop: outcome } };
  const back = new URL(settings.WEBSITE_URL);
  back.searchParams.set('whoop', outcome);
  return { file: new Response(null, { status: 302, headers: { Location: back.href } }) };
}

async function requireAutomationKey(request: Request, settings: Settings): Promise<void> {
  const expected = settings.MAKE_SHARED_SECRET ?? '';
  // Make's API key connection uses Authorization unless another header is chosen.
  const given =
    request.headers.get('X-Automation-Key') ??
    (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (expected.length < MIN_AUTOMATION_KEY || !(await sameText(given, expected, 'automation'))) {
    // Enough to tell a missing header from a wrong key, without logging either key.
    console.warn(
      JSON.stringify({
        event: 'automation_refused',
        configured: expected.length >= MIN_AUTOMATION_KEY,
        givenLength: given.length,
        expectedLength: expected.length,
        usedAuthorization: request.headers.has('Authorization'),
        usedQuery: new URL(request.url).search.length > 1,
      }),
    );
    throw new ApiError(401, 'unauthorized', 'The automation key is not right.');
  }
}

/** What Make.com may ask for. Nothing here changes the owner's records, apart from WHOOP's own. */
async function automation(
  request: Request,
  { coordinator, settings, fetcher }: Context,
  action: string,
): Promise<Reply> {
  if (action === 'whoop-sync') return { data: await coordinator.whoop.sync() };
  const notion = new Notion(notionConfig(settings), fetcher);
  if (action === 'report') return { data: await makeReport(notion, coordinator, await readJson(request)) };
  if (action === 'report-sent') return { data: await reportSent(coordinator, await readJson(request)) };
  if (action === 'backup') return { data: await planBackup(notion) };
  if (action === 'backup-part') return { data: await readBackupPart(notion, await readJson(request)) };
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

async function route(request: Request, context: Context): Promise<Reply> {
  const { pathname, searchParams, origin } = new URL(request.url);

  if (pathname === '/health') {
    allow(request, 'GET');
    const health: Health = {
      service: 'fitness-worker',
      status: 'healthy',
      time: new Date().toISOString(),
    };
    return { data: health };
  }
  if (pathname === '/login') {
    allow(request, 'POST');
    return login(request, context);
  }

  if (pathname === '/whoop/callback') {
    allow(request, 'GET');
    return whoopCallback(context, searchParams);
  }
  if (pathname.startsWith('/automation/')) {
    await requireAutomationKey(request, context.settings);
    allow(request, 'POST');
    return automation(request, context, pathname.slice('/automation/'.length));
  }

  // Everything below needs a session, including unknown paths, which then reveal nothing.
  const secrets = authSecrets(context.settings);
  const session = await requireSession(request, secrets);

  if (pathname === '/session/renew') {
    allow(request, 'POST');
    return { data: await issueSession(secrets, Date.now(), session.loggedInAt) };
  }
  if (pathname === '/setup/check') {
    allow(request, 'GET');
    return { data: await new Notion(notionConfig(context.settings), context.fetcher).checkSetup() };
  }
  const [, area, key = '', id, ...rest] = pathname.split('/');
  if (area === 'data' && isResourceKey(key) && rest.length === 0) {
    return data(request, context, key, id, searchParams);
  }
  if (area === 'nutrition' && id === undefined) return nutrition(request, context, key, searchParams);
  if (area === 'progress' && id === undefined) return progress(request, context, key);
  if (area === 'body' && id === undefined) return bodyRoutes(request, context, key, searchParams);
  if (area === 'whoop' && id === undefined) return whoop(request, context, key, origin);
  if (pathname === '/dashboard') {
    allow(request, 'GET');
    return { data: await readDashboard(new Notion(notionConfig(context.settings), context.fetcher)) };
  }
  if (pathname === '/awards/check') {
    allow(request, 'POST');
    const notion = new Notion(notionConfig(context.settings), context.fetcher);
    return { data: await checkAwards(notion, context.coordinator) };
  }
  if (pathname === '/goals/weekly') {
    allow(request, 'GET', 'POST');
    const notion = new Notion(notionConfig(context.settings), context.fetcher);
    if (request.method === 'GET') return { data: await readWeeklyGoal(notion) };
    return { data: await setWeeklyGoal(notion, await readJson(request)) };
  }
  if (pathname === '/recovery') {
    allow(request, 'GET', 'POST');
    const notion = new Notion(notionConfig(context.settings), context.fetcher);
    if (request.method === 'GET') return { data: await readRecovery(notion) };
    return { data: await checkIn(notion, context.coordinator, await readJson(request)) };
  }
  if (area === 'workouts' && id === undefined) return workouts(request, context, key, searchParams);
  throw new ApiError(404, 'not_found', 'No such endpoint.');
}

export async function handleRequest(request: Request, context: Context): Promise<Response> {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  let cors: Record<string, string> = {};
  let response: Response;
  try {
    cors = corsHeaders(request, context.settings);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reply = await route(request, context);
    if (reply.file) {
      response = new Response(reply.file.body, reply.file);
      for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    } else response = json({ ok: true, data: reply.data }, reply.status ?? 200, cors);
  } catch (error) {
    if (error instanceof ApiError) {
      const { code, message, status, extra } = error;
      response = json(
        { ok: false, error: { code, message, requestId, ...(extra.fields && { fields: extra.fields }) } },
        status,
        {
          ...cors,
          ...(extra.retryAfter && { 'Retry-After': String(extra.retryAfter) }),
          ...(extra.allow && { Allow: extra.allow }),
        },
      );
    } else {
      // Details go to the log only; the client gets an id to look them up with.
      console.error(JSON.stringify({ event: 'error', requestId, error: String(error) }));
      response = json(
        { ok: false, error: { code: 'internal_error', message: 'Something went wrong.', requestId } },
        500,
        cors,
      );
    }
  }
  // The query string is left out, because searches and filters are personal.
  console.log(
    JSON.stringify({
      event: 'request',
      requestId,
      method: request.method,
      path: new URL(request.url).pathname,
      status: response.status,
      ms: Date.now() - started,
    }),
  );
  return response;
}
