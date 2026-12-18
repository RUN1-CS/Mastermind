import { ref, watch } from "vue";
import { defineStore } from "pinia";
import { readStorage, writeStorage } from "@/shared/storage";

export type ThemeMode = "light" | "dark" | "system";
export type Density = "comfortable" | "compact";

const THEME_KEY = "mm.theme";
const DENSITY_KEY = "mm.density";

function isTheme(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}
function isDensity(value: unknown): value is Density {
  return value === "comfortable" || value === "compact";
}

/** Per-user display preferences. Applied to <html> so tokens and custom CSS can react to them. */
export const usePreferencesStore = defineStore("preferences", () => {
  const savedTheme = readStorage(THEME_KEY);
  const savedDensity = readStorage(DENSITY_KEY);
  const theme = ref<ThemeMode>(isTheme(savedTheme) ? savedTheme : "system");
  const density = ref<Density>(
    isDensity(savedDensity) ? savedDensity : "comfortable",
  );

  function apply() {
    const root = document.documentElement;
    if (theme.value === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme.value);
    root.setAttribute("data-density", density.value);
  }

  watch(theme, (value) => {
    writeStorage(THEME_KEY, value);
    apply();
  });
  watch(density, (value) => {
    writeStorage(DENSITY_KEY, value);
    apply();
  });
  apply();

  return { theme, density };
});
