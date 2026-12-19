import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto.ts";

const key = randomBytes(32).toString("base64");

describe("secret encryption", () => {
  it("round-trips and never stores plain text", () => {
    const stored = encryptSecret("ghp_exampletoken", key);
    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain("ghp_exampletoken");
    expect(decryptSecret(stored, key)).toBe("ghp_exampletoken");
  });

  it("uses a fresh nonce each time", () => {
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });

  it("refuses a wrong key or tampered data", () => {
    const stored = encryptSecret("secret", key);
    expect(() =>
      decryptSecret(stored, randomBytes(32).toString("base64")),
    ).toThrow();
    const tampered =
      stored.slice(0, -2) + (stored.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptSecret(tampered, key)).toThrow();
  });
});
