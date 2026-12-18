import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiRequestError, apiFetch } from "../client";

const Schema = z.object({ status: z.string() });

function mockFetch(response: Response | Error | (() => Response)) {
  const fn = vi.fn(async () => {
    if (response instanceof Error) throw response;
    // A body can only be read once, so build a fresh response per call.
    return typeof response === "function" ? response() : response.clone();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("apiFetch", () => {
  it("returns validated data", async () => {
    mockFetch(Response.json({ status: "ok" }));
    await expect(apiFetch("/health", { schema: Schema })).resolves.toEqual({
      status: "ok",
    });
  });

  it("decodes the standard error shape", async () => {
    mockFetch(
      Response.json(
        { error: { code: "forbidden", message: "No access" } },
        { status: 403 },
      ),
    );
    await expect(apiFetch("/x", { schema: Schema })).rejects.toMatchObject({
      code: "forbidden",
      status: 403,
      message: "No access",
    });
  });

  it("maps a non-JSON failure to a code from the status", async () => {
    mockFetch(new Response("Bad gateway", { status: 502 }));
    await expect(apiFetch("/x", { schema: Schema })).rejects.toMatchObject({
      code: "internal",
      status: 502,
    });
  });

  it("reports an unreachable API as a network error", async () => {
    mockFetch(new TypeError("Failed to fetch"));
    const error = await apiFetch("/x", { schema: Schema }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ code: "network" });
  });

  it("accepts listed statuses as a normal body", async () => {
    mockFetch(Response.json({ status: "not_ready" }, { status: 503 }));
    await expect(
      apiFetch("/ready", { schema: Schema, okStatuses: [503] }),
    ).resolves.toEqual({ status: "not_ready" });
  });

  it("rejects a response that does not match the schema", async () => {
    mockFetch(Response.json({ nope: true }));
    await expect(apiFetch("/health", { schema: Schema })).rejects.toMatchObject(
      { code: "internal" },
    );
  });

  it("adds the CSRF header only to unsafe methods", async () => {
    const fn = mockFetch(() => Response.json({ status: "ok" }));
    await apiFetch("/a", { schema: Schema });
    await apiFetch("/b", { schema: Schema, method: "POST", body: {} });
    const calls = fn.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(
      (calls[0]![1].headers as Record<string, string>)["X-Requested-With"],
    ).toBeUndefined();
    expect(
      (calls[1]![1].headers as Record<string, string>)["X-Requested-With"],
    ).toBe("mastermind");
  });
});
