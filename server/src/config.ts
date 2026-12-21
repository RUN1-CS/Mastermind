import { readFileSync } from "node:fs";
import { z } from "zod";
import { LocaleSchema } from "@mastermind/contracts";

/** Variables that may be supplied as a file path through NAME_FILE (Docker secrets). */
const SECRET_VARIABLES = [
  "DATABASE_URL",
  "MASTER_KEY",
  "OIDC_CLIENT_SECRET",
] as const;

const booleanFromString = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ROLE: z.enum(["api", "worker", "all"]).default("all"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.url(),
  DATABASE_URL: z.string().min(1),
  /** 32 random bytes, base64 encoded. Encrypts stored provider tokens and secrets. */
  MASTER_KEY: z
    .string()
    .refine((value) => Buffer.from(value, "base64").length === 32, {
      message:
        "must be 32 bytes encoded as base64 (generate with: openssl rand -base64 32)",
    }),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DEFAULT_LOCALE: LocaleSchema.default("en"),
  ORG_TIMEZONE: z
    .string()
    .default("UTC")
    .refine(isValidTimeZone, {
      message: "must be an IANA time zone such as UTC or Asia/Tokyo",
    }),
  TRUSTED_PROXY: booleanFromString.default(false),
  SESSION_IDLE_HOURS: z.coerce.number().positive().default(8),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().positive().default(7),
  SYNC_ENABLED: booleanFromString.default(true),
  SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(10).default(120),
  /** While webhooks are arriving, polling slows to this safety interval. */
  SYNC_SAFETY_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(900),
  SYNC_BACKFILL_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  MIGRATIONS_DIR: z.string().default("./migrations"),
  /** Bootstrap values for the first OIDC provider; later providers are managed in Admin. */
  /** Lets sign-in talk to an identity provider over plain http. Only for a private network you fully trust. */
  OIDC_ALLOW_INSECURE_HTTP: booleanFromString.default(false),
  OIDC_ISSUER: z.preprocess(emptyToUndefined, z.url().optional()),
  OIDC_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  OIDC_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
  BOOTSTRAP_ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.email().optional()),
});

export type Config = z.infer<typeof EnvSchema>;

export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(
      `Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`,
    );
    this.name = "ConfigError";
    this.issues = issues;
  }
}

type Env = Record<string, string | undefined>;

function resolveSecrets(env: Env, readFile: (path: string) => string): Env {
  const resolved: Env = { ...env };
  for (const name of SECRET_VARIABLES) {
    const filePath = env[`${name}_FILE`];
    if (!filePath) continue;
    if (env[name])
      throw new ConfigError([
        `${name} and ${name}_FILE are both set; use only one`,
      ]);
    try {
      resolved[name] = readFile(filePath).trim();
    } catch (error) {
      throw new ConfigError([
        `${name}_FILE could not be read (${filePath}): ${(error as Error).message}`,
      ]);
    }
  }
  return resolved;
}

/** Validates the environment once at startup. The process refuses to start on invalid values. */
export function loadConfig(
  env: Env = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): Config {
  const parsed = EnvSchema.safeParse(resolveSecrets(env, readFile));
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "config"}: ${issue.message}`,
      ),
    );
  }
  const config = parsed.data;
  const oidcSet = [
    config.OIDC_ISSUER,
    config.OIDC_CLIENT_ID,
    config.OIDC_CLIENT_SECRET,
  ].filter(Boolean);
  if (oidcSet.length > 0 && oidcSet.length < 3) {
    throw new ConfigError([
      "OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET must be set together",
    ]);
  }
  return config;
}
