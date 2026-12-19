import type { ApiErrorCode } from '@fitness/shared';

interface Extra {
  fields?: Record<string, string>;
  retryAfter?: number;
  allow?: string;
}

/** An error whose message is safe to show to the person using the website. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly extra: Extra;

  constructor(status: number, code: ApiErrorCode, message: string, extra: Extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
