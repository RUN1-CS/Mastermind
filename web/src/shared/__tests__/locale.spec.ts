import { describe, expect, it } from "vitest";
import { resolvePreferredLocale } from "../locale";

describe("resolvePreferredLocale", () => {
  it("prefers a saved choice over the browser", () => {
    expect(
      resolvePreferredLocale({ saved: "ja", browserLanguages: ["en-US"] }),
    ).toBe("ja");
  });

  it("uses the browser language when nothing is saved", () => {
    expect(
      resolvePreferredLocale({
        saved: null,
        browserLanguages: ["fr-FR", "ja-JP"],
      }),
    ).toBe("ja");
  });

  it("ignores an unsupported saved value", () => {
    expect(
      resolvePreferredLocale({ saved: "cs", browserLanguages: ["en-GB"] }),
    ).toBe("en");
  });

  it("falls back to the organization default", () => {
    expect(
      resolvePreferredLocale({
        saved: null,
        browserLanguages: ["de"],
        organizationDefault: "ja",
      }),
    ).toBe("ja");
  });
});
