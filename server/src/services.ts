import type { Context } from "hono";
import type { Logger } from "pino";
import type pg from "pg";
import type { Grant, StreamEvent } from "@mastermind/contracts";
import type { Config } from "./config.ts";
import { appendAudit, type AuditEntry } from "./db/audit.ts";
import { publishEvent } from "./db/events.ts";

export interface AuthContext {
  user: {
    id: string;
    email: string;
    displayName: string;
    locale: "en" | "ja" | null;
  };
  sessionId: string;
  groups: string[];
  grants: Grant[];
}

export type AppEnv = {
  Variables: { auth: AuthContext | null; requestId: string };
};
export type AppContext = Context<AppEnv>;

export interface Services {
  config: Config;
  pool: pg.Pool;
  logger: Logger;
  /** Tells every open browser that something changed (ids only; they re-read through the API). */
  publish: (event: StreamEvent) => Promise<void>;
  /** Records who did what, with the request's client address. */
  audit: (
    c: AppContext,
    entry: Omit<AuditEntry, "actorId" | "actorLabel" | "ip">,
  ) => Promise<void>;
}

export function clientIp(c: AppContext, config: Config): string | null {
  if (config.TRUSTED_PROXY) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return (
    (
      c.env as
        | { incoming?: { socket?: { remoteAddress?: string } } }
        | undefined
    )?.incoming?.socket?.remoteAddress ?? null
  );
}

export function createServices(
  config: Config,
  pool: pg.Pool,
  logger: Logger,
): Services {
  return {
    config,
    pool,
    logger,
    publish: async (event) => {
      try {
        await publishEvent(pool, event);
      } catch (error) {
        logger.warn({ err: error }, "could not publish a live update");
      }
    },
    audit: async (c, entry) => {
      const auth = c.get("auth");
      try {
        await appendAudit(pool, {
          ...entry,
          actorId: auth?.user.id ?? null,
          actorLabel: auth?.user.email ?? "system",
          ip: clientIp(c, config),
        });
      } catch (error) {
        // An audit failure must be loud, but must not leave the person with a half-done action unexplained.
        logger.error(
          { err: error, action: entry.action },
          "failed to write audit entry",
        );
        throw error;
      }
      // Every audited change is a configuration change somebody else's screen may need to show.
      const scope = entry.action.split(".")[0] ?? "config";
      if (
        ["division", "channel", "access", "integration", "identity"].includes(
          scope,
        )
      )
        void publishEvent(pool, { type: "config.changed", scope }).catch(
          () => {},
        );
    },
  };
}
