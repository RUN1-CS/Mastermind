import { DEFAULT_LOCALE, isLocale, type Locale } from "@mastermind/contracts";
import { readStorage } from "./storage.ts";

export const LOCALE_STORAGE_KEY = "mm.locale";

let configuredDefault: Locale = DEFAULT_LOCALE;

/** Set once at start-up from the runtime config the web container writes. */
export function setOrganizationDefaultLocale(locale: Locale): void {
  configuredDefault = locale;
}

/**
 * Locale resolution order (the URL prefix is applied by the router before this):
 * saved preference, browser language, organization default.
 * The OIDC locale claim joins this list once sign-in exists.
 */
export function resolvePreferredLocale(options?: {
  saved?: string | null;
  browserLanguages?: readonly string[];
  organizationDefault?: Locale;
}): Locale {
  const saved = options?.saved ?? readStorage(LOCALE_STORAGE_KEY);
  if (isLocale(saved)) return saved;

  const languages =
    options?.browserLanguages ??
    (typeof navigator === "undefined" ? [] : navigator.languages);
  for (const language of languages) {
    const base = language.toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return options?.organizationDefault ?? configuredDefault;
}
