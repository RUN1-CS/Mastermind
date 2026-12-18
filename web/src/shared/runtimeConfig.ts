import { z } from "zod";
import { LocaleSchema } from "@mastermind/contracts";

/** Written by the web container at start-up from environment variables, so one image runs everywhere. */
const RuntimeConfigSchema = z.object({
  defaultLocale: LocaleSchema.default("en"),
});
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const response = await fetch("/config.json", { cache: "no-store" });
    if (!response.ok) throw new Error(String(response.status));
    return RuntimeConfigSchema.parse(await response.json());
  } catch {
    return RuntimeConfigSchema.parse({});
  }
}
