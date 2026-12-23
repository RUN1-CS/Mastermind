import { Hono } from "hono";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { ZodError } from "zod";
import {
  HTTP_STATUS_FOR_CODE,
  type ApiError,
  type ApiErrorCode,
  type Health,
  type Readiness,
} from "@mastermind/contracts";
import { AppError } from "./errors.ts";
import { adminRoutes } from "./modules/admin/routes.ts";
import { authMiddleware, csrfMiddleware } from "./modules/auth/session.ts";
import { authRoutes } from "./modules/auth/routes.ts";
import { conversationRoutes } from "./modules/conversations/routes.ts";
import { integrationRoutes } from "./modules/integrations/routes.ts";
import { webhookRoutes } from "./modules/integrations/webhook.ts";
import { streamRoutes } from "./modules/stream/routes.ts";
import type { EventBus } from "./modules/stream/bus.ts";
import { organizationRoutes } from "./modules/organization/routes.ts";
import type { AppEnv, Services } from "./services.ts";

export interface AppDeps {
  version: string;
  logger: { error: (obj: unknown, msg?: string) => void };
  checks: {
    database: () => Promise<boolean>;
    migrations: () => Promise<boolean>;
  };
  /** When present the full API is mounted. Health and readiness work without it. */
  services?: Services;
  /** Needed for the live stream. */
  bus?: EventBus;
}

function errorBody(
  code: ApiErrorCode,
  message: string,
  details?: unknown,
): ApiError {
  return {
    error: { code, message, ...(details === undefined ? {} : { details }) },
  };
}

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.use("*", requestId());
  app.use(
    "*",
    secureHeaders({
      // This service returns JSON only; the web origin's CSP is set by the proxy.
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
      referrerPolicy: "no-referrer",
      strictTransportSecurity: "max-age=31536000; includeSubDomains",
    }),
  );
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.get("/api/v1/health", (c) => {
    const body: Health = {
      status: "ok",
      version: deps.version,
      time: new Date().toISOString(),
    };
    return c.json(body);
  });

  app.get("/api/v1/ready", async (c) => {
    const [database, migrations] = await Promise.all([
      deps.checks.database(),
      deps.checks.migrations(),
    ]);
    const ready = database && migrations;
    const body: Readiness = {
      status: ready ? "ready" : "not_ready",
      checks: { database, migrations },
    };
    return c.json(body, ready ? 200 : 503);
  });

  if (deps.services) {
    const api = new Hono<AppEnv>();
    api.use("*", authMiddleware(deps.services));
    api.use("*", csrfMiddleware(deps.services));
    api.route("/", authRoutes(deps.services));
    api.route("/", organizationRoutes(deps.services));
    api.route("/", adminRoutes(deps.services));
    api.route("/", integrationRoutes(deps.services));
    api.route("/", conversationRoutes(deps.services));
    if (deps.bus) api.route("/", streamRoutes(deps.services, deps.bus));
    app.route("/api/v1", api);
    // Webhooks authenticate with a signature, not a session, and are not subject to the browser CSRF check.
    app.route("/", webhookRoutes(deps.services));
  }

  app.notFound((c) => c.json(errorBody("not_found", "Route not found"), 404));

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json(
        errorBody(error.code, error.message, error.details),
        HTTP_STATUS_FOR_CODE[error.code] as 400,
      );
    }
    if (error instanceof ZodError) {
      return c.json(
        errorBody(
          "validation_failed",
          "Request validation failed",
          error.issues,
        ),
        422,
      );
    }
    deps.logger.error(
      { err: error, requestId: c.get("requestId") },
      "Unhandled error",
    );
    return c.json(errorBody("internal", "Internal server error"), 500);
  });

  return app;
}
