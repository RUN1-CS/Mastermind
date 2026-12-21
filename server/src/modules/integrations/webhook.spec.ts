import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "./webhook.ts";

const secret = "s3cret";
const body = new TextEncoder().encode('{"repository":{"id":7}}');
const digest = (b: Uint8Array, s = secret) =>
  createHmac("sha256", s).update(b).digest("hex");
const headers = (entries: Record<string, string>) => ({
  get: (name: string) => entries[name.toLowerCase()] ?? null,
});

describe("verifyWebhookSignature", () => {
  it("accepts the GitHub header form", () => {
    expect(
      verifyWebhookSignature(
        headers({ "x-hub-signature-256": `sha256=${digest(body)}` }),
        body,
        secret,
      ),
    ).toBe(true);
  });
  it("accepts the Gitea header form", () => {
    expect(
      verifyWebhookSignature(
        headers({ "x-gitea-signature": digest(body) }),
        body,
        secret,
      ),
    ).toBe(true);
  });
  it("rejects a changed body, a wrong secret, and a missing or malformed signature", () => {
    const tampered = new TextEncoder().encode('{"repository":{"id":8}}');
    expect(
      verifyWebhookSignature(
        headers({ "x-gitea-signature": digest(body) }),
        tampered,
        secret,
      ),
    ).toBe(false);
    expect(
      verifyWebhookSignature(
        headers({ "x-gitea-signature": digest(body, "other") }),
        body,
        secret,
      ),
    ).toBe(false);
    expect(verifyWebhookSignature(headers({}), body, secret)).toBe(false);
    expect(
      verifyWebhookSignature(
        headers({ "x-gitea-signature": "abc" }),
        body,
        secret,
      ),
    ).toBe(false);
    expect(
      verifyWebhookSignature(
        headers({ "x-gitea-signature": "z".repeat(64) }),
        body,
        secret,
      ),
    ).toBe(false);
  });
});
