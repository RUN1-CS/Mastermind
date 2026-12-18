import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  HealthSchema,
  ReadinessSchema,
} from "@mastermind/contracts";
import { createApp, type AppDeps } from "./app.ts";
import { AppError } from "./errors.ts";

function makeApp(overrides: Partial<AppDeps["checks"]> = {}) {
  return createApp({
    version: "1.2.3",
    logger: { error: () => {} },
    checks: {
      database: async () => true,
      migrations: async () => true,
      ...overrides,
    },
  });
}

describe("health and readiness", () => {
  it("reports liveness without touching dependencies", async () => {
    const response = await makeApp({ database: async () => false }).request(
      "/api/v1/health",
    );
    expect(response.status).toBe(200);
    expect(HealthSchema.parse(await response.json()).version).toBe("1.2.3");
  });

  it("is ready when the database and migrations are fine", async () => {
    const response = await makeApp().request("/api/v1/ready");
    expect(response.status).toBe(200);
    expect(ReadinessSchema.parse(await response.json()).status).toBe("ready");
  });

  it("is not ready when migrations are pending", async () => {
    const response = await makeApp({ migrations: async () => false }).request(
      "/api/v1/ready",
    );
    expect(response.status).toBe(503);
    const body = ReadinessSchema.parse(await response.json());
    expect(body.checks).toEqual({ database: true, migrations: false });
  });
});

describe("errors and headers", () => {
  it("uses the standard error shape for unknown routes", async () => {
    const response = await makeApp().request("/api/v1/nope");
    expect(response.status).toBe(404);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe(
      "not_found",
    );
  });

  it("maps AppError codes to HTTP statuses", async () => {
    const app = makeApp();
    app.get("/boom", () => {
      throw new AppError("forbidden", "No access", { need: "manage:access" });
    });
    const response = await app.request("/boom");
    expect(response.status).toBe(403);
    const body = ApiErrorSchema.parse(await response.json());
    expect(body.error.details).toEqual({ need: "manage:access" });
  });

  it("hides internal error details", async () => {
    const app = makeApp();
    app.get("/crash", () => {
      throw new Error("database password is hunter2");
    });
    const response = await app.request("/crash");
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("hunter2");
  });

  it("sets security headers and disables caching on the API", async () => {
    const response = await makeApp().request("/api/v1/health");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});
