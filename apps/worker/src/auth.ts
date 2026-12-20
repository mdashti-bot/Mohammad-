import type { Session } from '@fitness/shared';
import { ApiError } from './errors.ts';

const DAY = 24 * 60 * 60 * 1000;
/** A session lasts this long unless the website renews it. */
const SESSION_LIFETIME = 7 * DAY;
/** After this long the passphrase is needed again, however often the session was renewed. */
const MAX_LOGIN_AGE = 30 * DAY;

interface Secrets {
  passphrase: string;
  signingKey: string;
}
interface Payload {
  loggedInAt: number;
  expiresAt: number;
}

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);

/** The passphrase is part of the key, so changing it signs every device out. */
const sessionKey = (s: Secrets) => hmacKey(`session\0${s.signingKey}\0${s.passphrase}`);

/** Compares keyed hashes, so timing reveals nothing about the passphrase. */
export async function passphraseMatches(candidate: string, secrets: Secrets): Promise<boolean> {
  return sameText(candidate, secrets.passphrase, `login\0${secrets.signingKey}`);
}

export async function sameText(candidate: string, expected: string, secret: string): Promise<boolean> {
  const key = await hmacKey(secret);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(expected));
  return crypto.subtle.verify('HMAC', key, signed, encoder.encode(candidate));
}

export async function issueSession(
  secrets: Secrets,
  now = Date.now(),
  loggedInAt = now,
): Promise<Session> {
  const expiresAt = Math.min(now + SESSION_LIFETIME, loggedInAt + MAX_LOGIN_AGE);
  const body = toBase64Url(encoder.encode(JSON.stringify({ loggedInAt, expiresAt } satisfies Payload)));
  const signature = await crypto.subtle.sign('HMAC', await sessionKey(secrets), encoder.encode(body));
  return { token: `${body}.${toBase64Url(new Uint8Array(signature))}`, expiresAt };
}

/** Returns the session's contents, or throws if it is missing, altered or expired. */
export async function requireSession(
  request: Request,
  secrets: Secrets,
  now = Date.now(),
): Promise<Payload> {
  const denied = new ApiError(401, 'unauthorized', 'Please sign in.');
  const match = /^Bearer ([\w-]+)\.([\w-]+)$/.exec(request.headers.get('Authorization') ?? '');
  if (!match) throw denied;
  const [, body = '', signature = ''] = match;
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      await sessionKey(secrets),
      fromBase64Url(signature),
      encoder.encode(body),
    );
    if (!valid) throw denied;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as Payload;
    if (!(payload.expiresAt > now)) throw denied;
    return payload;
  } catch {
    throw denied;
  }
}
