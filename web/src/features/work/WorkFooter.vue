<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { CapabilityFlags, ProviderKind } from "@mastermind/contracts";
import { relativeTime } from "./format";

const STALE_AFTER_MS = 10 * 60_000;

const props = defineProps<{
  counts: { open: number; total: number };
  lastSyncedAt: string | null;
  providers: Array<{
    provider: ProviderKind;
    capabilities: CapabilityFlags | null;
  }>;
  showChecksNote?: boolean;
}>();
const { t, locale } = useI18n();

const stale = computed(
  () =>
    props.lastSyncedAt !== null &&
    Date.now() - new Date(props.lastSyncedAt).getTime() > STALE_AFTER_MS,
);

// Say honestly where a provider gives us less: Gitea reports CI as commit statuses, not check runs.
const statusProviders = computed(() =>
  props.showChecksNote
    ? props.providers
        .filter(
          (p) => p.capabilities && !p.capabilities.supportsWorkflowCheckRuns,
        )
        .map((p) =>
          t(
            p.provider === "github"
              ? "lists.providerGithub"
              : "lists.providerGitea",
          ),
        )
    : [],
);
</script>

<template>
  <footer class="mt-4 space-y-1 text-[0.8125rem] text-muted">
    <p
      v-if="stale && lastSyncedAt"
      class="rounded-md bg-warning-soft px-3 py-2 text-warning"
      role="status"
    >
      {{ t("lists.stale", { time: relativeTime(lastSyncedAt, locale) }) }}
    </p>
    <p>
      {{ t("lists.openOf", { open: counts.open, total: counts.total }) }}
      <span aria-hidden="true"> · </span>
      {{
        lastSyncedAt
          ? t("lists.synced", { time: relativeTime(lastSyncedAt, locale) })
          : t("lists.neverSynced")
      }}
    </p>
    <p v-for="name in statusProviders" :key="name">
      {{ t("lists.noteStatuses", { provider: name }) }}
    </p>
  </footer>
</template>
