<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";

defineProps<{ busy: boolean; error: string | null }>();
const emit = defineEmits<{ send: [body: string] }>();
const { t } = useI18n();
const text = ref("");

function submit() {
  const body = text.value.trim();
  if (!body) return;
  emit("send", body);
}
/** Called by the parent when the message went through. */
defineExpose({ clear: () => (text.value = "") });
</script>

<template>
  <form class="grid gap-2" data-mm="composer" @submit.prevent="submit">
    <label class="mm-field"
      ><span class="sr-only">{{ t("conversations.feed.composerLabel") }}</span>
      <textarea
        v-model="text"
        class="mm-textarea"
        rows="3"
        maxlength="20000"
        :placeholder="t('conversations.feed.composerPlaceholder')"
        @keydown.ctrl.enter="submit"
        @keydown.meta.enter="submit"
      />
    </label>
    <p v-if="error" class="text-[0.875rem] text-danger" role="alert">
      {{ error }}
    </p>
    <div>
      <button
        type="submit"
        class="mm-button"
        data-variant="primary"
        :disabled="busy || !text.trim()"
      >
        {{
          busy ? t("conversations.feed.sending") : t("conversations.feed.send")
        }}
      </button>
    </div>
  </form>
</template>
