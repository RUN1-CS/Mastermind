import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/** Format: v1:<base64 of iv(12) + tag(16) + ciphertext>. The version prefix leaves room for key rotation. */
export function encryptSecret(plain: string, masterKeyBase64: string): string {
  const key = Buffer.from(masterKeyBase64, "base64");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

export function decryptSecret(stored: string, masterKeyBase64: string): string {
  const [version, payload] = stored.split(":");
  if (version !== "v1" || !payload)
    throw new Error("Unsupported secret format");
  const raw = Buffer.from(payload, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(masterKeyBase64, "base64"),
    raw.subarray(0, 12),
  );
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    decipher.update(raw.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
