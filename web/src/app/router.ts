import {
  createRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type RouterHistory,
} from "vue-router";
import {
  LOCALES,
  isLocale,
  type Locale,
  type Permission,
} from "@mastermind/contracts";
import { resolvePreferredLocale } from "@/shared/locale";
import { useAuthStore } from "@/stores/auth";
import { setLocale, type AppI18n } from "./i18n";

declare module "vue-router" {
  interface RouteMeta {
    /** Needs a signed-in person. */
    requiresAuth?: boolean;
    /** Needs this permission at any scope; the server still enforces it. */
    permission?: Permission;
  }
}

const LOCALE_PATTERN = LOCALES.join("|");
const TABS = "dashboard|prs|issues|metrics|channels";
const rootRedirect = () => ({
  name: "overview",
  params: { locale: resolvePreferredLocale() },
});

/**
 * Routes live under /:locale so switching language swaps one path segment and keeps the rest.
 * Division and channel addresses use editable slugs; the hub redirects old slugs.
 */
export function createAppRouter(history: RouterHistory, i18n: AppI18n) {
  const router = createRouter({
    history,
    routes: [
      { path: "/", redirect: rootRedirect },
      // The server redirects here after a failed sign-in, before it knows the language.
      {
        path: "/login",
        redirect: (to) => ({
          name: "login",
          params: { locale: resolvePreferredLocale() },
          query: to.query,
        }),
      },
      {
        path: `/:locale(${LOCALE_PATTERN})`,
        children: [
          {
            path: "login",
            name: "login",
            component: () => import("@/features/auth/LoginView.vue"),
          },
          {
            path: "",
            component: () => import("@/components/layout/AppShell.vue"),
            meta: { requiresAuth: true },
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
                path: `d/:divisionSlug/:tab(${TABS})?`,
                name: "division",
                component: () =>
                  import("@/features/workspace/DivisionHubView.vue"),
              },
              {
                path: "d/:divisionSlug/c/:channelSlug",
                name: "division-channel",
                component: () => import("@/features/workspace/ChannelView.vue"),
              },
              {
                path: "c/:channelSlug",
                name: "channel",
                component: () => import("@/features/workspace/ChannelView.vue"),
              },
              {
                path: "t/:threadId",
                name: "thread",
                component: () =>
                  import("@/features/conversations/ThreadView.vue"),
              },
              {
                path: "admin/organization",
                name: "admin-organization",
                meta: { permission: "division.manage" },
                component: () =>
                  import("@/features/admin/OrganizationView.vue"),
              },
              {
                path: "admin/access",
                name: "admin-access",
                meta: { permission: "access.manage" },
                component: () => import("@/features/admin/AccessView.vue"),
              },
              {
                path: "admin/integrations",
                name: "admin-integrations",
                meta: { permission: "integrations.manage" },
                component: () =>
                  import("@/features/admin/IntegrationsView.vue"),
              },
              {
                path: "admin/identity",
                name: "admin-identity",
                meta: { permission: "access.manage" },
                component: () => import("@/features/admin/IdentityView.vue"),
              },
              {
                path: "forbidden",
                name: "forbidden",
                component: () =>
                  import("@/features/not-found/ForbiddenView.vue"),
              },
              {
                path: ":pathMatch(.*)*",
                name: "not-found",
                component: () =>
                  import("@/features/not-found/NotFoundView.vue"),
              },
            ],
          },
        ],
      },
      { path: "/:pathMatch(.*)*", redirect: rootRedirect },
    ],
  });

  router.beforeEach(async (to) => {
    const locale = to.params["locale"];
    if (typeof locale === "string" && isLocale(locale))
      await setLocale(i18n, locale);

    const auth = useAuthStore();
    const needsAuth = to.matched.some((record) => record.meta.requiresAuth);
    if (!needsAuth && to.name !== "login") return true;
    await auth.ensureLoaded();

    if (to.name === "login") {
      if (auth.status !== "authenticated") return true;
      const target =
        typeof to.query["returnTo"] === "string" ? to.query["returnTo"] : null;
      return target && target.startsWith("/") && !target.startsWith("//")
        ? target
        : { name: "overview", params: { locale: to.params["locale"] } };
    }
    if (auth.status !== "authenticated") {
      return {
        name: "login",
        params: { locale: to.params["locale"] },
        query: { returnTo: to.fullPath },
      };
    }
    const required = to.matched
      .map((record) => record.meta.permission)
      .find(Boolean);
    if (required && !auth.allowsAnywhere(required))
      return { name: "forbidden", params: { locale: to.params["locale"] } };
    return true;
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
