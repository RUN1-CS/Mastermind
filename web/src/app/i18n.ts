import { createI18n } from "vue-i18n";
import { DEFAULT_LOCALE, type Locale } from "@mastermind/contracts";
import { writeStorage } from "@/shared/storage";
import { LOCALE_STORAGE_KEY } from "@/shared/locale";

/** One lazily loaded file per locale and namespace: locales/<locale>/<namespace>.json */
const loaders = import.meta.glob<{ default: Record<string, unknown> }>(
  "../locales/*/*.json",
);

async function loadMessages(locale: Locale): Promise<Record<string, unknown>> {
  const messages: Record<string, unknown> = {};
  const entries = Object.entries(loaders).filter(([path]) =>
    path.includes(`/locales/${locale}/`),
  );
  await Promise.all(
    entries.map(async ([path, load]) => {
      const namespace = path.split("/").pop()!.replace(".json", "");
      const module = await load();
      // The core namespace is mounted at the root; others live under their own name.
      if (namespace === "core") Object.assign(messages, module.default);
      else messages[namespace] = module.default;
    }),
  );
  return messages;
}

export function createAppI18n() {
  return createI18n({
    legacy: false,
    locale: DEFAULT_LOCALE,
    fallbackLocale: DEFAULT_LOCALE,
    messages: {},
    datetimeFormats: {
      en: { short: { hour: "2-digit", minute: "2-digit", second: "2-digit" } },
      ja: { short: { hour: "2-digit", minute: "2-digit", second: "2-digit" } },
    },
    // Missing keys are caught by the locale parity test; never show raw keys silently in production.
    missingWarn: false,
    fallbackWarn: false,
  });
}
export type AppI18n = ReturnType<typeof createAppI18n>;

/** Tracks which locales each i18n instance has loaded (instances are created per app and per test). */
const loadedByInstance = new WeakMap<object, Set<Locale>>();

export async function setLocale(i18n: AppI18n, locale: Locale): Promise<void> {
  let loaded = loadedByInstance.get(i18n);
  if (!loaded) {
    loaded = new Set<Locale>();
    loadedByInstance.set(i18n, loaded);
  }
  if (!loaded.has(locale)) {
    i18n.global.setLocaleMessage(locale, (await loadMessages(locale)) as never);
    loaded.add(locale);
  }
  if (!loaded.has(DEFAULT_LOCALE)) {
    i18n.global.setLocaleMessage(
      DEFAULT_LOCALE,
      (await loadMessages(DEFAULT_LOCALE)) as never,
    );
    loaded.add(DEFAULT_LOCALE);
  }
  i18n.global.locale.value = locale;
  document.documentElement.setAttribute("lang", locale);
  writeStorage(LOCALE_STORAGE_KEY, locale);
}
