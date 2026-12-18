import { ApiErrorSchema, type ApiErrorCode } from "@mastermind/contracts";
import type { ZodType } from "zod";

export const API_BASE = "/api/v1";

export class ApiRequestError extends Error {
  readonly code: ApiErrorCode | "network";
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: ApiErrorCode | "network",
    message: string,
    status: number,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function codeForStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 422) return "validation_failed";
  if (status === 429) return "rate_limited";
  if (status === 503) return "not_ready";
  return "internal";
}

export interface ApiFetchOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Validates and types the response body. */
  schema: ZodType<T>;
  /** Statuses whose body is the expected shape rather than an API error (for example 503 from /ready). */
  okStatuses?: readonly number[];
}

/** The one place the web app talks to the API. Adds the CSRF header and decodes the standard error shape. */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions<T>,
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-Requested-With"] = "mastermind";
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ?? null,
    });
  } catch (cause) {
    if ((cause as Error).name === "AbortError") throw cause;
    throw new ApiRequestError("network", "The API could not be reached", 0);
  }

  const accepted =
    response.ok || (options.okStatuses?.includes(response.status) ?? false);
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    /* empty or non-JSON body */
  }

  if (!accepted) {
    const parsed = ApiErrorSchema.safeParse(payload);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiRequestError(code, message, response.status, details);
    }
    throw new ApiRequestError(
      codeForStatus(response.status),
      `Request failed with status ${response.status}`,
      response.status,
    );
  }

  const result = options.schema.safeParse(payload);
  if (!result.success) {
    throw new ApiRequestError(
      "internal",
      "The API returned an unexpected response",
      response.status,
      result.error.issues,
    );
  }
  return result.data;
}
