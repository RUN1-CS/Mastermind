<script setup lang="ts">
defineProps<{ title: string; body?: string }>();
</script>

<template>
  <div class="border-l-2 border-line-strong py-1 pl-4" data-mm="empty-state">
    <p class="font-semibold">{{ title }}</p>
    <p v-if="body" class="mt-1 max-w-prose text-[0.9375rem] text-muted">
      {{ body }}
    </p>
    <slot />
  </div>
</template>
