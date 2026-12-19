import { describe, expect, it } from "vitest";
import {
  CapabilityFlagsSchema,
  EMPTY_SIGNALS,
  LocalizedNameSchema,
  briefSignalView,
  makeEntityId,
  missingCapabilities,
  NO_CAPABILITIES,
  parseEntityId,
} from "./index.ts";

describe("entity IDs", () => {
  it("namespaces by provider, repository and number", () => {
    expect(makeEntityId({ provider: "github", repoId: 42, number: 7 })).toBe(
      "github:42:7",
    );
    expect(makeEntityId({ provider: "gitea", repoId: 42, number: 7 })).toBe(
      "gitea:42:7",
    );
  });

  it("never collides across providers with the same repo ID and number", () => {
    const a = makeEntityId({ provider: "github", repoId: 1, number: 1 });
    const b = makeEntityId({ provider: "gitea", repoId: 1, number: 1 });
    expect(a).not.toBe(b);
  });

  it("round-trips", () => {
    expect(parseEntityId("gitea:12:345")).toEqual({
      provider: "gitea",
      repoId: "12",
      number: "345",
    });
  });

  it("rejects malformed IDs", () => {
    expect(parseEntityId("github:1")).toBeNull();
    expect(parseEntityId("gitlab:1:2")).toBeNull();
    expect(parseEntityId("github:1:2:3")).toBeNull();
    expect(() =>
      makeEntityId({ provider: "github", repoId: "a:b", number: 1 }),
    ).toThrow();
  });
});

describe("capabilities", () => {
  it("reports what a feature is missing", () => {
    expect(
      missingCapabilities(NO_CAPABILITIES, ["supportsNativeSecurityAlerts"]),
    ).toEqual(["supportsNativeSecurityAlerts"]);
    expect(
      missingCapabilities(
        { ...NO_CAPABILITIES, supportsWorkflowCheckRuns: true },
        ["supportsWorkflowCheckRuns"],
      ),
    ).toEqual([]);
  });

  it("requires all four flags", () => {
    expect(
      CapabilityFlagsSchema.safeParse({ supportsGraphqlSearch: true }).success,
    ).toBe(false);
  });
});

describe("localized names", () => {
  it("requires both locales and a badge-safe length", () => {
    expect(
      LocalizedNameSchema.safeParse({
        en: "Quality",
        ja: "品質エンジニアリング",
      }).success,
    ).toBe(true);
    expect(LocalizedNameSchema.safeParse({ en: "Quality" }).success).toBe(
      false,
    );
    expect(
      LocalizedNameSchema.safeParse({ en: "x".repeat(33), ja: "x" }).success,
    ).toBe(false);
  });
});

describe("signals", () => {
  it("exposes the names used in the product brief", () => {
    expect(briefSignalView(EMPTY_SIGNALS)).toEqual({
      architectureTags: [],
      infraTags: [],
      qualityTags: [],
      touchesSecurityPaths: false,
      hasSecurityFlag: false,
    });
  });
});

import {
  can,
  canAnywhere,
  ChannelPatchSchema,
  ScopeSchema,
  SlugSchema,
  type Grant,
} from "./index.ts";

describe("access", () => {
  const org: Grant = {
    permission: "division.view",
    scope: { type: "org", id: null },
  };
  const security: Grant = {
    permission: "channel.manage",
    scope: { type: "division", id: "div-sec" },
  };
  const oneChannel: Grant = {
    permission: "channel.post",
    scope: { type: "channel", id: "ch-1" },
  };

  it("lets an org grant apply everywhere", () => {
    expect(can([org], "division.view", { divisionId: "anything" })).toBe(true);
  });

  it("scopes a division grant to that division only", () => {
    expect(can([security], "channel.manage", { divisionId: "div-sec" })).toBe(
      true,
    );
    expect(can([security], "channel.manage", { divisionId: "div-qa" })).toBe(
      false,
    );
    expect(can([security], "channel.manage")).toBe(false);
  });

  it("scopes a channel grant to that channel", () => {
    expect(
      can([oneChannel], "channel.post", {
        channelId: "ch-1",
        divisionId: "div-sec",
      }),
    ).toBe(true);
    expect(can([oneChannel], "channel.post", { channelId: "ch-2" })).toBe(
      false,
    );
  });

  it("never grants a permission that was not given", () => {
    expect(can([org], "access.manage")).toBe(false);
    expect(canAnywhere([security], "channel.manage")).toBe(true);
    expect(canAnywhere([security], "access.manage")).toBe(false);
  });

  it("requires an id for every scope except org", () => {
    expect(ScopeSchema.safeParse({ type: "org", id: null }).success).toBe(true);
    expect(ScopeSchema.safeParse({ type: "division", id: null }).success).toBe(
      false,
    );
    expect(ScopeSchema.safeParse({ type: "org", id: "x" }).success).toBe(false);
  });
});

describe("organization input", () => {
  it("accepts clean slugs only", () => {
    expect(SlugSchema.safeParse("rfc-adr-decisions").success).toBe(true);
    expect(SlugSchema.safeParse("Bad Slug").success).toBe(false);
    expect(SlugSchema.safeParse("-x").success).toBe(false);
  });

  it("allows partial channel updates", () => {
    expect(ChannelPatchSchema.safeParse({ slug: "new-name" }).success).toBe(
      true,
    );
  });
});
