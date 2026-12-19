import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useAuthStore } from "../auth";

const me = {
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "a@example.com",
    displayName: "A",
    locale: null,
  },
  grants: [
    { permission: "channel.manage", scope: { type: "division", id: "sec" } },
  ],
};

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => vi.unstubAllGlobals());

describe("auth store", () => {
  it("becomes authenticated and answers permission questions with scope", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(me)),
    );
    const auth = useAuthStore();
    await auth.ensureLoaded();
    expect(auth.status).toBe("authenticated");
    expect(auth.allows("channel.manage", { divisionId: "sec" })).toBe(true);
    expect(auth.allows("channel.manage", { divisionId: "qa" })).toBe(false);
    expect(auth.allowsAnywhere("channel.manage")).toBe(true);
    expect(auth.isAdmin).toBe(true);
  });

  it("treats a 401 as signed out, not as an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "unauthenticated", message: "Sign in required" } },
          { status: 401 },
        ),
      ),
    );
    const auth = useAuthStore();
    await auth.ensureLoaded();
    expect(auth.status).toBe("anonymous");
    expect(auth.isAdmin).toBe(false);
  });

  it("loads only once when asked repeatedly", async () => {
    const fetcher = vi.fn(async () => Response.json(me));
    vi.stubGlobal("fetch", fetcher);
    const auth = useAuthStore();
    await Promise.all([
      auth.ensureLoaded(),
      auth.ensureLoaded(),
      auth.ensureLoaded(),
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("surfaces a network failure instead of pretending to be signed out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const auth = useAuthStore();
    await expect(auth.ensureLoaded()).rejects.toMatchObject({
      code: "network",
    });
    expect(auth.status).toBe("unknown");
  });
});
