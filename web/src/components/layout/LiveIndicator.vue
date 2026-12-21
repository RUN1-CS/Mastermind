<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { LiveStatus } from "@/shared/useLiveUpdates";

defineProps<{ status: LiveStatus }>();
const { t } = useI18n();
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 text-[0.75rem] text-muted"
    role="status"
    data-mm="live-indicator"
    :data-status="status"
    :title="status === 'live' ? t('shell.liveTitle') : t('shell.offlineTitle')"
  >
    <span
      class="size-2 rounded-full"
      :class="status === 'live' ? 'bg-success' : 'bg-warning'"
      aria-hidden="true"
    />
    <span class="hidden sm:inline">{{
      status === "live"
        ? t("shell.live")
        : status === "connecting"
          ? t("shell.connecting")
          : t("shell.reconnecting")
    }}</span>
    <span class="sr-only sm:hidden">{{
      status === "live" ? t("shell.live") : t("shell.reconnecting")
    }}</span>
  </span>
</template>
