import { beforeEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { usePreferencesStore } from "../preferences";

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-density");
  setActivePinia(createPinia());
});

describe("preferences store", () => {
  it("applies and persists the theme", async () => {
    const preferences = usePreferencesStore();
    preferences.theme = "dark";
    await nextTick();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("mm.theme")).toBe("dark");
  });

  it("follows the system when set to system", async () => {
    const preferences = usePreferencesStore();
    preferences.theme = "dark";
    await nextTick();
    preferences.theme = "system";
    await nextTick();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("restores saved density", () => {
    window.localStorage.setItem("mm.density", "compact");
    setActivePinia(createPinia());
    expect(usePreferencesStore().density).toBe("compact");
    expect(document.documentElement.getAttribute("data-density")).toBe(
      "compact",
    );
  });
});
