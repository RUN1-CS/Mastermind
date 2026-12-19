<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  ProviderFilterSchema,
  type ProviderFilter,
} from "@mastermind/contracts";
import SegmentedControl from "@/components/ui/SegmentedControl.vue";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

/** The provider filter lives in the URL (?provider=), so it survives navigation and can be shared. */
const current = computed<ProviderFilter>(() => {
  const parsed = ProviderFilterSchema.safeParse(route.query["provider"]);
  return parsed.success ? parsed.data : "all";
});
const options = computed(() => [
  { value: "all" as const, label: t("shell.providerAll") },
  { value: "github" as const, label: t("shell.providerGithub") },
  { value: "gitea" as const, label: t("shell.providerGitea") },
]);

function change(next: ProviderFilter) {
  const { provider: _drop, ...rest } = route.query;
  void router.replace({
    query: next === "all" ? rest : { ...rest, provider: next },
  });
}
</script>

<template>
  <SegmentedControl
    :label="t('shell.provider')"
    :options="options"
    :model-value="current"
    @update:model-value="change"
  />
</template>
