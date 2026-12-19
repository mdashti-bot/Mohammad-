import type { ApiErrorCode, ApiResponse, Health } from '@fitness/shared';

export interface Env {
  ALLOWED_ORIGINS: string;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!origin || !allowed.includes(origin)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json<T>(body: ApiResponse<T>, status: number, headers: Record<string, string>): Response {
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

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  let cors: Record<string, string> = {};
  const fail = (code: ApiErrorCode, message: string, status: number, extra = {}) =>
    json({ ok: false, error: { code, message, requestId } }, status, { ...cors, ...extra });

  try {
    cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    if (pathname === '/health') {
      if (request.method !== 'GET') {
        return fail('method_not_allowed', 'Use GET.', 405, { Allow: 'GET' });
      }
      const data: Health = {
        service: 'fitness-worker',
        status: 'healthy',
        time: new Date().toISOString(),
      };
      return json({ ok: true, data }, 200, cors);
    }
    return fail('not_found', 'No such endpoint.', 404);
  } catch (error) {
    // Details go to the log only; the client gets an id to look them up with.
    console.error(JSON.stringify({ requestId, error: String(error) }));
    return fail('internal_error', 'Something went wrong.', 500);
  }
}

export default { fetch: handleRequest } satisfies ExportedHandler<Env>;
