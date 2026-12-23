export class RateLimitError extends Error {
  readonly resetAt: Date;
  constructor(resetAt: Date, message = "Rate limit reached") {
    super(message);
    this.name = "RateLimitError";
    this.resetAt = resetAt;
  }
}
/** The token was rejected or lacks permission. Retrying will not help until an admin fixes it. */
export class ProviderAuthError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ProviderAuthError";
    this.status = status;
  }
}
export class NotFoundError extends Error {
  constructor(path: string) {
    super(`Not found: ${path}`);
    this.name = "NotFoundError";
  }
}
/** The provider understood the request and said no (for example "cannot request a review from the author"). */
export class ProviderRejectedError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ProviderRejectedError";
    this.status = status;
  }
}
/** Network trouble or a 5xx: worth retrying with backoff. */
export class TransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransientError";
  }
}

export interface ClientOptions {
  baseUrl: string;
  token: string | null;
  authScheme: "Bearer" | "token";
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface Page<T> {
  data: T;
  next: string | null;
  headers: Headers;
}

const parseNext = (link: string | null): string | null => {
  if (!link) return null;
  for (const part of link.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (match) return match[1] ?? null;
  }
  return null;
};

/** Small HTTP client shared by the adapters: auth, rate-limit awareness, pagination, same-origin guard. */
export class ApiClient {
  readonly origin: string;
  remaining: number | null = null;
  readonly #opts: ClientOptions;

  constructor(options: ClientOptions) {
    this.#opts = options;
    this.origin = new URL(options.baseUrl).origin;
  }

  async get<T>(
    pathOrUrl: string,
    query: Record<string, string | number | undefined> = {},
  ): Promise<Page<T>> {
    return this.request<T>("GET", pathOrUrl, query);
  }

  async send<T>(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<Page<T>> {
    return this.request<T>(method, path, {}, body);
  }

  async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    pathOrUrl: string,
    query: Record<string, string | number | undefined> = {},
    body?: unknown,
  ): Promise<Page<T>> {
    const url = new URL(
      pathOrUrl.startsWith("http")
        ? pathOrUrl
        : this.#opts.baseUrl.replace(/\/$/, "") + pathOrUrl,
    );
    // A pagination link must never send the token to another host.
    if (url.origin !== this.origin)
      throw new Error(`Refusing to call another origin: ${url.origin}`);
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) url.searchParams.set(key, String(value));

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "mastermind",
      ...this.#opts.headers,
    };
    if (this.#opts.token)
      headers["Authorization"] = `${this.#opts.authScheme} ${this.#opts.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    let response: Response;
    try {
      response = await (this.#opts.fetchImpl ?? fetch)(url, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.#opts.timeoutMs ?? 30_000),
      });
    } catch (error) {
      throw new TransientError(
        `Could not reach ${url.host}: ${(error as Error).message}`,
      );
    }

    const remaining = response.headers.get("x-ratelimit-remaining");
    if (remaining !== null && Number.isFinite(Number(remaining)))
      this.remaining = Number(remaining);

    if (
      response.status === 429 ||
      (response.status === 403 &&
        (this.remaining === 0 || response.headers.has("retry-after")))
    ) {
      const retry = Number(response.headers.get("retry-after"));
      const reset = Number(response.headers.get("x-ratelimit-reset"));
      const resetAt =
        retry > 0
          ? new Date(Date.now() + retry * 1000)
          : reset > 0
            ? new Date(reset * 1000)
            : new Date(Date.now() + 60_000);
      throw new RateLimitError(resetAt);
    }
    if (response.status === 401 || response.status === 403)
      throw new ProviderAuthError(
        response.status,
        `The provider refused the token (${response.status})`,
      );
    if (response.status === 404) throw new NotFoundError(url.pathname);
    if (response.status === 400 || response.status === 422) {
      const detail = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new ProviderRejectedError(
        response.status,
        detail?.message ??
          `The provider refused the request (${response.status})`,
      );
    }
    if (response.status >= 500)
      throw new TransientError(`${url.host} answered ${response.status}`);
    if (!response.ok)
      throw new Error(`Unexpected ${response.status} from ${url.pathname}`);

    const data =
      response.status === 204 ? null : await response.json().catch(() => null);
    return {
      data: data as T,
      next: parseNext(response.headers.get("link")),
      headers: response.headers,
    };
  }

  /** Follows Link: rel="next" until the callback says stop or pages run out. */
  async paginate<T>(
    path: string,
    query: Record<string, string | number | undefined>,
    take: (items: T[]) => boolean | void,
    maxPages = 200,
  ): Promise<void> {
    let page = await this.get<T[]>(path, query);
    for (let i = 0; i < maxPages; i++) {
      if (take(page.data) === false || !page.next) return;
      page = await this.get<T[]>(page.next);
    }
  }
}
