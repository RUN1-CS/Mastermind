<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t, locale } = useI18n();
</script>

<template>
  <div class="max-w-xl">
    <h1 class="text-2xl font-semibold tracking-tight">
      {{ t("notFound.title") }}
    </h1>
    <p class="mt-3 text-muted">{{ t("notFound.body") }}</p>
    <RouterLink
      class="mt-6 inline-block font-medium text-accent underline underline-offset-4"
      :to="{ name: 'overview', params: { locale } }"
    >
      {{ t("notFound.back") }}
    </RouterLink>
  </div>
</template>
