import { describe, expect, it } from "vitest";
import type { Channel, Division, Grant } from "@mastermind/contracts";
import { visibleWorkspace } from "./visibility.ts";

const division = (id: string, archived = false): Division => ({
  id,
  key: id,
  slug: id,
  name: { en: id, ja: id },
  description: { en: "", ja: "" },
  accent: "#000000",
  icon: "folder",
  sortOrder: 0,
  archived,
  isDefault: false,
  modified: false,
});
const channel = (
  id: string,
  divisionId: string | null,
  extra: Partial<Channel> = {},
): Channel => ({
  id,
  key: id,
  divisionId,
  slug: id,
  name: { en: id, ja: id },
  charter: { en: "x", ja: "x" },
  kind: "standard",
  viewPermission: null,
  sortOrder: 0,
  archived: false,
  isDefault: false,
  modified: false,
  ...extra,
});
const org = (permission: Grant["permission"]): Grant => ({
  permission,
  scope: { type: "org", id: null },
});

const divisions = [division("a"), division("b"), division("gone", true)];
const channels = [
  channel("a-1", "a"),
  channel("b-1", "b"),
  channel("gone-1", "gone"),
  channel("announce", null),
  channel("integrations", null, {
    kind: "system",
    viewPermission: "integrations.manage",
  }),
];

describe("visibleWorkspace", () => {
  it("shows nothing to someone with no grants except workspace-wide open channels", () => {
    const result = visibleWorkspace([], divisions, channels);
    expect(result.divisions).toEqual([]);
    expect(result.channels.map((c) => c.id)).toEqual(["announce"]);
  });

  it("limits a division-scoped viewer to that division", () => {
    const grants: Grant[] = [
      { permission: "division.view", scope: { type: "division", id: "a" } },
    ];
    const result = visibleWorkspace(grants, divisions, channels);
    expect(result.divisions.map((d) => d.id)).toEqual(["a"]);
    expect(result.channels.map((c) => c.id)).toEqual(["a-1", "announce"]);
  });

  it("hides archived items from members but not from managers", () => {
    const member = visibleWorkspace(
      [org("division.view")],
      divisions,
      channels,
    );
    expect(member.divisions.map((d) => d.id)).toEqual(["a", "b"]);
    const manager = visibleWorkspace(
      [org("division.view"), org("division.manage")],
      divisions,
      channels,
    );
    expect(manager.divisions.map((d) => d.id)).toContain("gone");
  });

  it("shows an admin channel only to people with its permission", () => {
    const plain = visibleWorkspace([org("division.view")], divisions, channels);
    expect(plain.channels.map((c) => c.id)).not.toContain("integrations");
    const admin = visibleWorkspace(
      [org("division.view"), org("integrations.manage")],
      divisions,
      channels,
    );
    expect(admin.channels.map((c) => c.id)).toContain("integrations");
  });
});
