import {
  createRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type RouterHistory,
} from "vue-router";
import { LOCALES, isLocale, type Locale } from "@mastermind/contracts";
import { resolvePreferredLocale } from "@/shared/locale";
import { setLocale, type AppI18n } from "./i18n";

const LOCALE_PATTERN = LOCALES.join("|");

/**
 * Routes live under /:locale so switching language swaps one path segment and keeps the rest.
 * Division, channel and thread routes join here in later phases.
 */
export function createAppRouter(history: RouterHistory, i18n: AppI18n) {
  const router = createRouter({
    history,
    routes: [
      {
        path: "/",
        redirect: () => ({
          name: "overview",
          params: { locale: resolvePreferredLocale() },
        }),
      },
      {
        path: `/:locale(${LOCALE_PATTERN})`,
        component: () => import("@/components/layout/AppShell.vue"),
        children: [
          {
            path: "",
            redirect: (to) => ({
              name: "overview",
              params: to.params,
              query: to.query,
            }),
          },
          {
            path: "overview",
            name: "overview",
            component: () => import("@/features/overview/OverviewView.vue"),
          },
          {
            path: ":pathMatch(.*)*",
            name: "not-found",
            component: () => import("@/features/not-found/NotFoundView.vue"),
          },
        ],
      },
      {
        path: "/:pathMatch(.*)*",
        redirect: () => ({
          name: "overview",
          params: { locale: resolvePreferredLocale() },
        }),
      },
    ],
  });

  router.beforeEach(async (to) => {
    const locale = to.params["locale"];
    if (typeof locale === "string" && isLocale(locale)) {
      await setLocale(i18n, locale);
    }
  });

  return router;
}

/** Same page, other language: only the locale segment changes. Filters and hash are kept. */
export function localeSwitchTarget(
  route: RouteLocationNormalizedLoaded,
  locale: Locale,
): RouteLocationRaw {
  return {
    name: route.name ?? "overview",
    params: { ...route.params, locale },
    query: route.query,
    hash: route.hash,
  };
}
