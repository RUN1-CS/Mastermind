import { describe, expect, it } from "vitest";
import { rankCommands, type Command } from "../commands";

const make = (id: string, label: string, keywords: string[] = []): Command => ({
  id,
  group: "navigate",
  label,
  keywords,
  run: () => {},
});
const items = [
  make("a", "Software Engineering", [
    "ソフトウェアエンジニアリング",
    "software",
  ]),
  make("b", "Security Engineering & Ops", ["セキュリティ"]),
  make("c", "pr-reviews", ["PRレビュー"]),
];

describe("rankCommands", () => {
  it("keeps the order for an empty query", () => {
    expect(rankCommands(items, "  ").map((c) => c.id)).toEqual(["a", "b", "c"]);
  });
  it("ranks label prefixes above other matches", () => {
    expect(rankCommands(items, "se").map((c) => c.id)).toEqual(["b"]);
    expect(rankCommands(items, "engineering").map((c) => c.id)).toEqual([
      "a",
      "b",
    ]);
    const withPrefix = [...items, make("d", "Engineering handbook")];
    expect(rankCommands(withPrefix, "engineering").map((c) => c.id)).toEqual([
      "d",
      "a",
      "b",
    ]);
  });
  it("matches the name in the other language", () => {
    expect(rankCommands(items, "セキュリティ").map((c) => c.id)).toEqual(["b"]);
    expect(rankCommands(items, "ｐｒレビュー").map((c) => c.id)).toEqual(["c"]);
  });
  it("returns nothing when nothing matches", () => {
    expect(rankCommands(items, "zzz")).toEqual([]);
  });
});
