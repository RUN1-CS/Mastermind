import { describe, expect, it } from "vitest";
import { queryKeysFor } from "../liveEvents";

describe("live events", () => {
  it("refreshes the work lists when a repository changed", () => {
    expect(
      queryKeysFor({
        type: "entity.updated",
        repoId: "r",
        divisionIds: [],
        pulls: 1,
        issues: 0,
      }),
    ).toEqual(expect.arrayContaining([["pull-requests"], ["issues"]]));
  });
  it("refreshes navigation and admin screens when configuration changed", () => {
    expect(queryKeysFor({ type: "config.changed", scope: "division" })).toEqual(
      [["workspace"], ["admin"]],
    );
  });
  it("refreshes threads, feeds and discussion counts when a message arrives", () => {
    expect(
      queryKeysFor({
        type: "message.created",
        threadId: "t",
        channelId: null,
        audience: [],
      }),
    ).toEqual([["thread"], ["channel-feed"], ["pull-requests"], ["issues"]]);
  });
  it("refreshes connection health only for health events, and nothing for the greeting", () => {
    expect(queryKeysFor({ type: "sync.health", connectionId: "c" })).toEqual([
      ["admin", "connections"],
      ["admin", "repositories"],
    ]);
    expect(queryKeysFor({ type: "hello" })).toEqual([]);
  });
});
