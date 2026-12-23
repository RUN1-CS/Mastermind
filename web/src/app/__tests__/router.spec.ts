import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory } from "vue-router";
import type { Grant } from "@mastermind/contracts";
import { useAuthStore } from "@/stores/auth";
import { createAppI18n } from "../i18n";
import { createAppRouter, localeSwitchTarget } from "../router";

const member: Grant[] = [
  { permission: "division.view", scope: { type: "org", id: null } },
];
const admin: Grant[] = [
  ...member,
  { permission: "division.manage", scope: { type: "org", id: null } },
];

function setup(state: "anonymous" | "member" | "admin" = "member") {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  auth.status = state === "anonymous" ? "anonymous" : "authenticated";
  if (state !== "anonymous") {
    auth.me = {
      user: {
        id: "00000000-0000-4000-8000-000000000001",
        email: "a@example.com",
        displayName: "A",
        locale: null,
      },
      grants: state === "admin" ? admin : member,
    };
  }
  const i18n = createAppI18n();
  return { i18n, router: createAppRouter(createMemoryHistory(), i18n) };
}

beforeEach(() => window.localStorage.clear());

describe("locale routing", () => {
  it("keeps the page, filters and hash when switching language", async () => {
    const { router } = setup();
    await router.push("/en/overview?provider=gitea&sort=age#queue");
    await router.push(localeSwitchTarget(router.currentRoute.value, "ja"));
    expect(router.currentRoute.value.fullPath).toBe(
      "/ja/overview?provider=gitea&sort=age#queue",
    );
  });

  it("keeps the division and tab when switching language", async () => {
    const { router } = setup();
    await router.push("/en/d/security/issues?provider=github");
    await router.push(localeSwitchTarget(router.currentRoute.value, "ja"));
    expect(router.currentRoute.value.fullPath).toBe(
      "/ja/d/security/issues?provider=github",
    );
  });

  it("loads messages and sets the document language for the route locale", async () => {
    const { router, i18n } = setup();
    await router.push("/ja/overview");
    expect(i18n.global.locale.value).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
    expect(i18n.global.t("nav.overview")).toBe("IT全体の概要");
    expect(i18n.global.t("admin.common.save")).toBe("保存");
  });

  it("sends the bare root to the preferred locale", async () => {
    window.localStorage.setItem("mm.locale", "ja");
    const { router } = setup();
    await router.push("/");
    expect(router.currentRoute.value.fullPath).toBe("/ja/overview");
  });

  it("does not treat an unsupported locale as a locale", async () => {
    const { router } = setup();
    await router.push("/cs/overview");
    expect(router.currentRoute.value.path).toMatch(/^\/(en|ja)\/overview$/);
  });

  it("shows not-found inside the chosen locale", async () => {
    const { router } = setup();
    await router.push("/en/nowhere");
    expect(router.currentRoute.value.name).toBe("not-found");
    expect(router.currentRoute.value.params["locale"]).toBe("en");
  });
});

describe("access guards", () => {
  it("sends a signed-out visitor to sign in and remembers where they were going", async () => {
    const { router } = setup("anonymous");
    await router.push("/en/d/software/prs");
    expect(router.currentRoute.value.name).toBe("login");
    expect(router.currentRoute.value.query["returnTo"]).toBe(
      "/en/d/software/prs",
    );
  });

  it("lets a signed-out visitor see the sign-in page", async () => {
    const { router } = setup("anonymous");
    await router.push("/ja/login");
    expect(router.currentRoute.value.name).toBe("login");
  });

  it("keeps a signed-in person out of the sign-in page", async () => {
    const { router } = setup("member");
    await router.push("/en/login?returnTo=/en/d/quality");
    expect(router.currentRoute.value.fullPath).toBe("/en/d/quality");
  });

  it("refuses to follow an off-site returnTo after sign-in", async () => {
    const { router } = setup("member");
    await router.push("/en/login?returnTo=//evil.example.com");
    expect(router.currentRoute.value.name).toBe("overview");
  });

  it("sends someone without the permission to the forbidden page", async () => {
    const { router } = setup("member");
    await router.push("/en/admin/organization");
    expect(router.currentRoute.value.name).toBe("forbidden");
  });

  it("opens a thread inside the chosen language and keeps filters", async () => {
    const { router } = setup();
    await router.push(
      "/ja/t/0b6f3c52-0000-4000-8000-000000000001?provider=gitea",
    );
    expect(router.currentRoute.value.name).toBe("thread");
    await router.push(localeSwitchTarget(router.currentRoute.value, "en"));
    expect(router.currentRoute.value.fullPath).toBe(
      "/en/t/0b6f3c52-0000-4000-8000-000000000001?provider=gitea",
    );
  });

  it("lets an admin into the admin pages", async () => {
    const { router } = setup("admin");
    await router.push("/en/admin/organization");
    expect(router.currentRoute.value.name).toBe("admin-organization");
  });

  it("maps the server sign-in error redirect to the localized login page", async () => {
    window.localStorage.setItem("mm.locale", "ja");
    const { router } = setup("anonymous");
    await router.push("/login?error=account_disabled");
    expect(router.currentRoute.value.fullPath).toBe(
      "/ja/login?error=account_disabled",
    );
  });
});
