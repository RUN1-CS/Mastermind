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
