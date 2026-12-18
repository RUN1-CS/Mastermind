import type { ApiErrorCode } from "@mastermind/contracts";

/** Throw this from any handler; the error middleware turns it into the standard API error shape. */
export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }
}
