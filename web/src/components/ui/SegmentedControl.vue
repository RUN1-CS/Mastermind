<script setup lang="ts" generic="T extends string">
defineProps<{
  label: string;
  options: readonly {
    value: T;
    label: string;
    icon?: unknown;
    lang?: string;
  }[];
  modelValue: T;
}>();
defineEmits<{ "update:modelValue": [value: T] }>();
</script>

<template>
  <div class="mm-segmented" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :lang="option.lang"
      :aria-pressed="modelValue === option.value"
      :title="option.label"
      @click="$emit('update:modelValue', option.value)"
    >
      <component
        :is="option.icon"
        v-if="option.icon"
        :size="15"
        aria-hidden="true"
      />
      <span :class="option.icon ? 'sr-only' : ''">{{ option.label }}</span>
    </button>
  </div>
</template>
