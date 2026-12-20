<script setup lang="ts">
import { useI18n } from "vue-i18n";

defineProps<{
  states: readonly string[];
  stateLabel: (state: string) => string;
}>();
const q = defineModel<string>("q", { required: true });
const state = defineModel<string>("state", { required: true });
const { t } = useI18n();
</script>

<template>
  <div class="flex flex-wrap items-end gap-3">
    <label class="mm-field min-w-48 flex-1 sm:max-w-xs"
      ><span class="sr-only">{{ t("lists.search") }}</span>
      <input
        v-model="q"
        type="search"
        class="mm-input"
        :placeholder="t('lists.search')"
      />
    </label>
    <label class="mm-field"
      ><span class="sr-only">{{ t("lists.state") }}</span>
      <select v-model="state" class="mm-select" :aria-label="t('lists.state')">
        <option v-for="s in states" :key="s" :value="s">
          {{ stateLabel(s) }}
        </option>
      </select>
    </label>
  </div>
</template>
