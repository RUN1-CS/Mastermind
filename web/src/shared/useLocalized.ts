import { useI18n } from "vue-i18n";
import type { Locale } from "@mastermind/contracts";

/** Picks the current language from an { en, ja } pair. */
export function useLocalized() {
  const { locale } = useI18n();
  return (text: { en: string; ja: string }) => text[locale.value as Locale];
}
