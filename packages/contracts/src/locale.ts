import { z } from "zod";

export const LOCALES = ["en", "ja"] as const;
export const LocaleSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof LocaleSchema>;
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (LOCALES as readonly string[]).includes(value)
  );
}

/** Text that exists in every supported locale (names, charters, descriptions). */
export const LocalizedTextSchema = z.object({
  en: z.string().trim().min(1),
  ja: z.string().trim().min(1),
});
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

/** Same shape for names that must stay short enough for badges. */
export const LocalizedNameSchema = z.object({
  en: z.string().trim().min(1).max(32),
  ja: z.string().trim().min(1).max(32),
});
export type LocalizedName = z.infer<typeof LocalizedNameSchema>;

export function pickLocalized(text: LocalizedText, locale: Locale): string {
  return text[locale];
}
