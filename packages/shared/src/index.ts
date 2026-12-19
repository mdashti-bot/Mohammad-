/** Response shapes shared by the website and the Worker. */

export type ApiErrorCode = 'not_found' | 'method_not_allowed' | 'internal_error';

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ApiErrorCode; message: string; requestId: string } };

export interface Health {
  service: 'fitness-worker';
  status: 'healthy';
  time: string;
}
