import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Env } from './index';

const env: Env = { ALLOWED_ORIGINS: 'http://localhost:5173, https://example.github.io' };
const call = (path: string, init?: RequestInit, e: Env = env) =>
  handleRequest(new Request(`https://worker.test${path}`, init), e);

describe('worker', () => {
  it('reports healthy', async () => {
    const res = await call('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, data: { status: 'healthy' } });
  });

  it('allows listed origins and no others', async () => {
    const good = await call('/health', { headers: { Origin: 'https://example.github.io' } });
    expect(good.headers.get('Access-Control-Allow-Origin')).toBe('https://example.github.io');
    const bad = await call('/health', { headers: { Origin: 'https://evil.example' } });
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('answers preflight requests', async () => {
    const res = await call('/health', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });

  it('rejects unknown paths and wrong methods', async () => {
    expect((await call('/nope')).status).toBe(404);
    expect((await call('/health', { method: 'POST' })).status).toBe(405);
  });

  it('hides internal error details from the client', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      get ALLOWED_ORIGINS(): string {
        throw new Error('secret detail');
      },
    };
    const res = await call('/health', undefined, broken);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret detail');
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
