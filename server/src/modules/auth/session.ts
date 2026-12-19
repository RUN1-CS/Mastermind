import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { MiddlewareHandler } from "hono";
import { randomToken, sha256Hex } from "../../crypto.ts";
import { loadGrants } from "../../db/access.ts";
import {
  createSession,
  deleteSession,
  findActiveSession,
  touchSession,
} from "../../db/sessions.ts";
import { AppError } from "../../errors.ts";
import {
  clientIp,
  type AppContext,
  type AppEnv,
  type Services,
} from "../../services.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function sessionCookieName(services: Services): string {
  // The __Host- prefix needs HTTPS. Plain http (local development) falls back to a normal name.
  return services.config.PUBLIC_URL.startsWith("https:")
    ? "__Host-mm_session"
    : "mm_session";
}

export async function startSession(
  services: Services,
  c: AppContext,
  userId: string,
  groups: string[],
): Promise<void> {
  const token = randomToken();
  const { config } = services;
  const now = Date.now();
  await createSession(services.pool, {
    id: sha256Hex(token),
    userId,
    groups,
    idleExpiresAt: new Date(now + config.SESSION_IDLE_HOURS * HOUR),
    absoluteExpiresAt: new Date(now + config.SESSION_ABSOLUTE_DAYS * DAY),
    userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
    ip: clientIp(c, config),
  });
  setCookie(c, sessionCookieName(services), token, {
    httpOnly: true,
    secure: config.PUBLIC_URL.startsWith("https:"),
    sameSite: "Lax",
    path: "/",
    maxAge: Math.floor((config.SESSION_ABSOLUTE_DAYS * DAY) / 1000),
  });
}

export async function endSession(
  services: Services,
  c: AppContext,
): Promise<void> {
  const name = sessionCookieName(services);
  const token = getCookie(c, name);
  if (token) await deleteSession(services.pool, sha256Hex(token));
  deleteCookie(c, name, { path: "/" });
}

/** Loads the signed-in person (or null) and their grants for the request. */
export function authMiddleware(services: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("auth", null);
    const token = getCookie(c, sessionCookieName(services));
    if (token) {
      const id = sha256Hex(token);
      const active = await findActiveSession(services.pool, id);
      if (active) {
        // Extend the idle window at most once a minute so reads do not write on every request.
        if (Date.now() - active.last_seen_at.getTime() > 60_000) {
          await touchSession(
            services.pool,
            id,
            new Date(Date.now() + services.config.SESSION_IDLE_HOURS * HOUR),
          );
        }
        c.set("auth", {
          user: {
            id: active.user.id,
            email: active.user.email,
            displayName: active.user.display_name,
            locale: active.user.locale,
          },
          sessionId: id,
          groups: active.groups,
          grants: await loadGrants(
            services.pool,
            active.user.id,
            active.groups,
          ),
        });
      }
    }
    await next();
  };
}

/** Cross-site request forgery: SameSite cookies plus a required header and an Origin check on unsafe methods. */
export function csrfMiddleware(services: Services): MiddlewareHandler<AppEnv> {
  const origin = new URL(services.config.PUBLIC_URL).origin;
  return async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const headerOk = c.req.header("x-requested-with") === "mastermind";
      const requestOrigin = c.req.header("origin");
      if (
        !headerOk ||
        (requestOrigin !== undefined && requestOrigin !== origin)
      ) {
        throw new AppError("forbidden", "Cross-site request rejected");
      }
    }
    await next();
  };
}

/** Small in-memory limiter for the sign-in endpoints (per client address). */
export function rateLimit(
  max: number,
  windowMs: number,
): MiddlewareHandler<AppEnv> {
  const hits = new Map<string, { count: number; reset: number }>();
  return async (c, next) => {
    const key =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now)
      hits.set(key, { count: 1, reset: now + windowMs });
    else if (++entry.count > max)
      throw new AppError(
        "rate_limited",
        "Too many attempts. Try again shortly.",
      );
    if (hits.size > 5000)
      for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    await next();
  };
}
