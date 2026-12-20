import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const KEY = Buffer.alloc(32, 7).toString("base64");
const base = {
  PUBLIC_URL: "https://mastermind.example.com",
  DATABASE_URL: "postgres://u:p@db:5432/mastermind",
  MASTER_KEY: KEY,
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const config = loadConfig(base);
    expect(config.ROLE).toBe("all");
    expect(config.PORT).toBe(3000);
    expect(config.ORG_TIMEZONE).toBe("UTC");
    expect(config.DEFAULT_LOCALE).toBe("en");
    expect(config.TRUSTED_PROXY).toBe(false);
  });

  it("rejects a master key of the wrong length", () => {
    expect(() => loadConfig({ ...base, MASTER_KEY: "short" })).toThrow(
      ConfigError,
    );
  });

  it("rejects an unknown time zone and locale", () => {
    expect(() => loadConfig({ ...base, ORG_TIMEZONE: "Mars/Base" })).toThrow(
      ConfigError,
    );
    expect(() => loadConfig({ ...base, DEFAULT_LOCALE: "cs" })).toThrow(
      ConfigError,
    );
  });

  it("reads secrets from *_FILE paths and trims them", () => {
    const files: Record<string, string> = {
      "/run/secrets/db": "postgres://x:y@db/m\n",
    };
    const { DATABASE_URL: _omit, ...rest } = base;
    const config = loadConfig(
      { ...rest, DATABASE_URL_FILE: "/run/secrets/db" },
      (path) => {
        const content = files[path];
        if (content === undefined) throw new Error("ENOENT");
        return content;
      },
    );
    expect(config.DATABASE_URL).toBe("postgres://x:y@db/m");
  });

  it("refuses a variable given both directly and as a file", () => {
    expect(() =>
      loadConfig({ ...base, DATABASE_URL_FILE: "/x" }, () => "a"),
    ).toThrow(/both set/);
  });

  it("requires the OIDC bootstrap values together", () => {
    expect(() =>
      loadConfig({ ...base, OIDC_ISSUER: "https://idp.example.com" }),
    ).toThrow(/together/);
    const config = loadConfig({
      ...base,
      OIDC_ISSUER: "https://idp.example.com",
      OIDC_CLIENT_ID: "mastermind",
      OIDC_CLIENT_SECRET: "s3cret",
    });
    expect(config.OIDC_CLIENT_ID).toBe("mastermind");
  });

  it("keeps plain-http identity providers off unless asked", () => {
    expect(loadConfig(base).OIDC_ALLOW_INSECURE_HTTP).toBe(false);
    expect(
      loadConfig({ ...base, OIDC_ALLOW_INSECURE_HTTP: "true" })
        .OIDC_ALLOW_INSECURE_HTTP,
    ).toBe(true);
  });

  it("treats empty optional values as unset", () => {
    const config = loadConfig({
      ...base,
      OIDC_ISSUER: "",
      BOOTSTRAP_ADMIN_EMAIL: "",
    });
    expect(config.OIDC_ISSUER).toBeUndefined();
    expect(config.BOOTSTRAP_ADMIN_EMAIL).toBeUndefined();
  });
});
