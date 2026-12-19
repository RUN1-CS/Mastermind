<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { Monitor, Moon, Sun } from "lucide-vue-next";
import { LOCALES, type Locale } from "@mastermind/contracts";
import { localeSwitchTarget } from "@/app/router";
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
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <SegmentedControl
      :label="t('controls.language')"
      :options="localeOptions"
      :model-value="locale as Locale"
      @update:model-value="
        (next: Locale) => router.push(localeSwitchTarget(route, next))
      "
    />
    <SegmentedControl
      :label="t('controls.theme')"
      :options="themeOptions"
      :model-value="preferences.theme"
      @update:model-value="(next: ThemeMode) => (preferences.theme = next)"
    />
  </div>
</template>
