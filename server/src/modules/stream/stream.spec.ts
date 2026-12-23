import { describe, expect, it } from "vitest";
import type { Grant } from "@mastermind/contracts";
import { mayReceive } from "./routes.ts";

const view = (id: string | null): Grant => ({
  permission: "division.view",
  scope: id ? { type: "division", id } : { type: "org", id: null },
});

describe("who may hear which live update", () => {
  const update = {
    type: "entity.updated" as const,
    repoId: "r",
    divisionIds: ["sec", "qa"],
    pulls: 1,
    issues: 0,
  };
  it("limits repository updates to people who can see an owning or watching division", () => {
    expect(mayReceive([view("sec")], update)).toBe(true);
    expect(mayReceive([view("qa")], update)).toBe(true);
    expect(mayReceive([view("infra")], update)).toBe(false);
    expect(mayReceive([], update)).toBe(false);
    expect(mayReceive([view(null)], update)).toBe(true);
  });
  it("keeps connection health for people who manage integrations", () => {
    const health = { type: "sync.health" as const, connectionId: "c" };
    expect(mayReceive([view(null)], health)).toBe(false);
    expect(
      mayReceive(
        [
          {
            permission: "integrations.manage",
            scope: { type: "org", id: null },
          },
        ],
        health,
      ),
    ).toBe(true);
  });
  it("tells everyone that configuration changed", () => {
    expect(mayReceive([], { type: "config.changed", scope: "division" })).toBe(
      true,
    );
  });
});

describe("who may hear about new messages", () => {
  const audience = (
    a: Array<{
      divisionId: string | null;
      permission: "division.view" | "integrations.manage" | null;
    }>,
  ) => ({
    type: "message.created" as const,
    threadId: "t",
    channelId: null,
    audience: a,
  });
  it("limits a thread to the divisions of its item and the channels it was shared into", () => {
    const event = audience([
      { divisionId: "sec", permission: "division.view" },
      { divisionId: "qa", permission: "division.view" },
    ]);
    expect(mayReceive([view("sec")], event)).toBe(true);
    expect(mayReceive([view("qa")], event)).toBe(true);
    expect(mayReceive([view("infra")], event)).toBe(false);
  });
  it("lets everyone hear about an open workspace-wide channel, and only admins about an admin channel", () => {
    expect(
      mayReceive([], audience([{ divisionId: null, permission: null }])),
    ).toBe(true);
    const admin = audience([
      { divisionId: null, permission: "integrations.manage" },
    ]);
    expect(mayReceive([view(null)], admin)).toBe(false);
    expect(
      mayReceive(
        [
          {
            permission: "integrations.manage",
            scope: { type: "org", id: null },
          },
        ],
        admin,
      ),
    ).toBe(true);
  });
});
