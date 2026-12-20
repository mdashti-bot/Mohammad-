export * from './awards.ts';
export * from './meals.ts';
export * from './nutrition.ts';
export * from './progress.ts';
export * from './recovery.ts';
export * from './schema.ts';
export * from './workout.ts';

/** Response shapes shared by the website and the Worker. */

export type ApiErrorCode =
  | 'bad_request'
  | 'invalid_input'
  | 'unauthorized'
  | 'wrong_passphrase'
  | 'too_many_attempts'
  | 'not_found'
  | 'method_not_allowed'
  | 'not_configured'
  | 'notion_unavailable'
  | 'usda_not_configured'
  | 'usda_unavailable'
  | 'invalid_barcode'
  | 'barcode_unavailable'
  | 'whoop_not_configured'
  | 'whoop_not_connected'
  | 'whoop_unavailable'
  | 'internal_error';

export type ApiResponse<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: { code: ApiErrorCode; message: string; requestId: string; fields?: Record<string, string> };
    };

export interface Health {
  service: 'fitness-worker';
  status: 'healthy';
  time: string;
}

export interface Session {
  token: string;
  /** Milliseconds since 1970. */
  expiresAt: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface SetupCheck {
  ready: boolean;
  problems: string[];
}
