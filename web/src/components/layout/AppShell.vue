<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { Monitor, Moon, Sun } from "lucide-vue-next";
import { LOCALES, type Locale } from "@mastermind/contracts";
import { localeSwitchTarget } from "@/app/router";
import DivisionsBar from "@/components/ui/DivisionsBar.vue";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";
import { usePreferencesStore, type ThemeMode } from "@/stores/preferences";

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const preferences = usePreferencesStore();

const localeOptions = computed(() =>
  LOCALES.map((value) => ({
    value,
    label: t(`locales.${value}`),
    lang: value,
  })),
);
const themeOptions = computed(() => [
  { value: "light" as const, label: t("controls.themeLight"), icon: Sun },
  { value: "system" as const, label: t("controls.themeSystem"), icon: Monitor },
  { value: "dark" as const, label: t("controls.themeDark"), icon: Moon },
]);

function onLocaleChange(next: Locale) {
  void router.push(localeSwitchTarget(route, next));
}
function onThemeChange(next: ThemeMode) {
  preferences.theme = next;
}
</script>

<template>
  <a class="mm-skip-link" href="#main">{{ t("app.skipToContent") }}</a>

  <header class="border-b border-line bg-surface" data-mm="app-header">
    <div
      class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6"
    >
      <RouterLink
        :to="{ name: 'overview', params: { locale } }"
        class="block w-fit"
      >
        <span class="block text-lg font-semibold tracking-tight">{{
          t("app.name")
        }}</span>
        <DivisionsBar class="mt-1" />
      </RouterLink>

      <div class="flex flex-wrap items-center gap-3">
        <SegmentedControl
          :label="t('controls.language')"
          :options="localeOptions"
          :model-value="locale as Locale"
          @update:model-value="onLocaleChange"
        />
        <SegmentedControl
          :label="t('controls.theme')"
          :options="themeOptions"
          :model-value="preferences.theme"
          @update:model-value="onThemeChange"
        />
      </div>
    </div>
  </header>

  <main
    id="main"
    class="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12"
    data-mm="app-main"
  >
    <RouterView />
  </main>
</template>
