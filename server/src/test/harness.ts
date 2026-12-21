import { randomBytes } from "node:crypto";
import pg from "pg";
import { runner } from "node-pg-migrate";
import pino from "pino";
import { createApp } from "../app.ts";
import { loadConfig } from "../config.ts";
import { encryptSecret } from "../crypto.ts";
import { upsertProvider } from "../db/oidc.ts";
import { seedDefaults } from "../db/seed.ts";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { createEventBus } from "../modules/stream/bus.ts";
import { createServices } from "../services.ts";
import { startMockIdp } from "./mock-idp.ts";

export const TEST_DATABASE_URL = process.env["TEST_DATABASE_URL"];

/** A throwaway database per test file, so files can run in parallel. */
export async function createTestDatabase() {
  const admin = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  const name = `mm_test_${randomBytes(5).toString("hex")}`;
  await admin.query(`create database ${name}`);
  const url = new URL(TEST_DATABASE_URL!);
  url.pathname = `/${name}`;
  await runner({
    databaseUrl: url.toString(),
    dir: "./migrations",
    migrationsTable: "pgmigrations",
    direction: "up",
    log: () => {},
  });
  const pool = new pg.Pool({ connectionString: url.toString() });
  pool.on("error", () => {}); // dropping the database terminates idle connections; that is expected
  await seedDefaults(pool);
  return {
    pool,
    url: url.toString(),
    drop: async () => {
      await pool.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}

export interface HarnessOptions {
  bootstrapAdmin?: string;
  allowedDomains?: string[];
  linkByEmail?: boolean;
  nodeEnv?: "test" | "production";
  allowInsecureOidc?: boolean;
}

export async function createHarness(options: HarnessOptions = {}) {
  const database = await createTestDatabase();
  const idp = await startMockIdp("mastermind", "s3cret");
  const masterKey = randomBytes(32).toString("base64");
  const config = loadConfig({
    PUBLIC_URL: "http://localhost",
    DATABASE_URL: database.url,
    MASTER_KEY: masterKey,
    NODE_ENV: options.nodeEnv ?? "test",
    ...(options.allowInsecureOidc ? { OIDC_ALLOW_INSECURE_HTTP: "true" } : {}),
    ...(options.bootstrapAdmin
      ? { BOOTSTRAP_ADMIN_EMAIL: options.bootstrapAdmin }
      : {}),
  });
  await upsertProvider(database.pool, {
    id: "mock",
    name: "Mock IdP",
    issuer: idp.issuer,
    client_id: "mastermind",
    client_secret_enc: encryptSecret("s3cret", masterKey),
    scopes: "openid email profile",
    claim_map: {
      email: "email",
      name: "name",
      groups: "groups",
      locale: "locale",
    },
    allowed_domains: options.allowedDomains ?? [],
    link_by_email: options.linkByEmail ?? false,
    enabled: true,
  });
  const services = createServices(
    config,
    database.pool,
    pino({ level: "silent" }),
  );
  const bus = createEventBus(services);
  bus.start();
  const app = createApp({
    version: "test",
    logger: services.logger,
    services,
    bus,
    checks: { database: async () => true, migrations: async () => true },
  });

  /** Sign in through the real redirect flow and return the session cookie. */
  async function signIn(claims: Record<string, unknown>, returnTo = "/") {
    idp.setClaims(claims);
    const login = await app.request(
      `/api/v1/auth/oidc/mock/login?returnTo=${encodeURIComponent(returnTo)}`,
    );
    if (login.status !== 302)
      throw new Error(`login did not redirect: ${login.status}`);
    const authorize = await fetch(login.headers.get("location")!, {
      redirect: "manual",
    });
    const callback = new URL(authorize.headers.get("location")!);
    const done = await app.request(callback.pathname + callback.search);
    const cookie = (done.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    return { cookie, response: done, location: done.headers.get("location") };
  }

  /** Authenticated JSON request with the headers the CSRF check expects. */
  async function api(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {
      "x-requested-with": "mastermind",
    };
    if (options.cookie) headers["cookie"] = options.cookie;
    if (options.body !== undefined)
      headers["content-type"] = "application/json";
    const response = await app.request(`/api/v1${path}`, {
      method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text ? JSON.parse(text) : null,
      headers: response.headers,
    };
  }

  /** Serves the app on a real port, for tests where an outside server (Gitea) has to call it. */
  const servers: Array<ReturnType<typeof serve>> = [];
  async function serveHttp(): Promise<{ origin: string }> {
    const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.once("listening", () => resolve()),
    );
    return {
      origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    };
  }

  return {
    app,
    services,
    bus,
    pool: database.pool,
    idp,
    signIn,
    api,
    serveHttp,
    close: async () => {
      for (const server of servers) {
        (
          server as unknown as { closeAllConnections?: () => void }
        ).closeAllConnections?.();
        await new Promise<void>((r) => server.close(() => r()));
      }
      await bus.stop();
      await idp.close();
      await database.drop();
    },
  };
}
