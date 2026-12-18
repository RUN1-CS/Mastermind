import { createRequire } from "node:module";
import { pino, type Logger } from "pino";
import type { Config } from "./config.ts";

const require = createRequire(import.meta.url);

/** pino-pretty is a dev-only dependency: use it only when it is installed and a person is watching. */
function prettyAvailable(): boolean {
  if (!process.stdout.isTTY) return false;
  try {
    require.resolve("pino-pretty");
    return true;
  } catch {
    return false;
  }
}

export function createLogger(
  config: Pick<Config, "LOG_LEVEL" | "NODE_ENV">,
): Logger {
  return pino({
    level: config.LOG_LEVEL,
    // Never write secrets to logs, whatever a caller passes in.
    redact: {
      paths: [
        "*.password",
        "*.token",
        "*.secret",
        "*.authorization",
        "req.headers.authorization",
        "req.headers.cookie",
      ],
      censor: "[redacted]",
    },
    ...(config.NODE_ENV === "development" && prettyAvailable()
      ? { transport: { target: "pino-pretty", options: { colorize: true } } }
      : {}),
  });
}
