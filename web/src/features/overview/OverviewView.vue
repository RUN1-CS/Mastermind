<script setup lang="ts">
import { useI18n } from "vue-i18n";
import StatusPanel from "@/features/system/StatusPanel.vue";

const { t } = useI18n();
</script>

<template>
  <div class="max-w-2xl">
    <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">
      {{ t("overview.title") }}
    </h1>
    <p class="mt-3 max-w-prose text-muted">{{ t("overview.lead") }}</p>
    <div class="mt-10">
      <StatusPanel />
    </div>
  </div>
</template>
