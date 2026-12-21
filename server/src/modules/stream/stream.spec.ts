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
