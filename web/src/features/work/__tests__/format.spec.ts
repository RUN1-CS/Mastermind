import { describe, expect, it } from "vitest";
import { checksState, relativeTime, reviewSummary } from "../format";

const now = new Date("2026-12-20T12:00:00Z");

describe("relativeTime", () => {
  it("speaks English and Japanese", () => {
    expect(relativeTime("2026-12-20T11:57:00Z", "en", now)).toBe(
      "3 minutes ago",
    );
    expect(relativeTime("2026-12-20T11:57:00Z", "ja", now)).toBe("3 分前");
    expect(relativeTime("2026-12-18T12:00:00Z", "en", now)).toBe("2 days ago");
    expect(relativeTime("2026-12-19T12:00:00Z", "en", now)).toBe("yesterday");
  });
});

describe("reviewSummary", () => {
  it("puts requested changes first, then approval, then waiting", () => {
    expect(
      reviewSummary([{ state: "approved" }, { state: "changes_requested" }]),
    ).toBe("changes_requested");
    expect(reviewSummary([{ state: "approved" }, { state: "approved" }])).toBe(
      "approved",
    );
    expect(reviewSummary([{ state: "approved" }, { state: "pending" }])).toBe(
      "pending",
    );
    expect(reviewSummary([{ state: "commented" }])).toBe("commented");
    expect(reviewSummary([])).toBe("none");
  });
});

describe("checksState", () => {
  it("prefers failing over pending over passing, and says so when there are none", () => {
    expect(checksState({ total: 0, failing: 0, pending: 0 })).toBe("none");
    expect(checksState({ total: 3, failing: 1, pending: 1 })).toBe("failing");
    expect(checksState({ total: 3, failing: 0, pending: 1 })).toBe("pending");
    expect(checksState({ total: 3, failing: 0, pending: 0 })).toBe("passing");
  });
});
