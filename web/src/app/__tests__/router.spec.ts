import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory } from "vue-router";
import { createAppI18n } from "../i18n";
import { createAppRouter, localeSwitchTarget } from "../router";

function setup() {
  const i18n = createAppI18n();
  const router = createAppRouter(createMemoryHistory(), i18n);
  return { i18n, router };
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

  it("loads messages and sets the document language for the route locale", async () => {
    const { router, i18n } = setup();
    await router.push("/ja/overview");
    expect(i18n.global.locale.value).toBe("ja");
    expect(document.documentElement.lang).toBe("ja");
    expect(i18n.global.t("nav.overview")).toBe("IT全体の概要");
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
