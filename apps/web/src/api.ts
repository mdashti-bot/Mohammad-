import type { ApiErrorCode, ApiResponse, Session } from '@fitness/shared';

const BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '';
const SESSION_KEY = 'fitness.session';

export type FailureCode = ApiErrorCode | 'offline';

export class ApiFailure extends Error {
  constructor(readonly code: FailureCode) {
    super(code);
  }
}

function readSession(): Session | null {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return session && session.expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
}

const saveSession = (session: Session) => localStorage.setItem(SESSION_KEY, JSON.stringify(session));

export const signOut = () => localStorage.removeItem(SESSION_KEY);

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!BASE_URL) throw new ApiFailure('not_configured');
  const session = readSession();
  let result: ApiResponse<T>;
  try {
    const res = await fetch(new URL(path, BASE_URL), {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(session && { Authorization: `Bearer ${session.token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    result = (await res.json()) as ApiResponse<T>;
  } catch {
    throw new ApiFailure('offline');
  }
  if (result.ok) return result.data;
  if (result.error.code === 'unauthorized') signOut();
  throw new ApiFailure(result.error.code);
}

export async function signIn(passphrase: string): Promise<void> {
  saveSession(await api<Session>('/login', 'POST', { passphrase }));
}

/** Extends a saved session. Returns false if there is none or it has ended. */
export async function resumeSession(): Promise<boolean> {
  if (!readSession()) return false;
  try {
    saveSession(await api<Session>('/session/renew', 'POST'));
    return true;
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'unauthorized') return false;
    // Without a connection, carry on with the saved session so a workout can still be logged.
    if (error instanceof ApiFailure && error.code === 'offline') return true;
    throw error;
  }
}
