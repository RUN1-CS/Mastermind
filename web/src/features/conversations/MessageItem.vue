<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Gavel, CircleCheck, Trash2 } from "lucide-vue-next";
import type { Message } from "@mastermind/contracts";
import { relativeTime } from "@/features/work/format";
import { renderMarkdown } from "@/shared/markdown";
import { useAuthStore } from "@/stores/auth";

const props = defineProps<{
  message: Message;
  canMark?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{
  mark: [mark: "resolution" | "decision"];
  remove: [];
}>();
const { t, locale } = useI18n();
const auth = useAuthStore();

const html = computed(() =>
  props.message.deleted ? "" : renderMarkdown(props.message.body),
);
const mine = computed(() => props.message.author?.id === auth.me?.user.id);
const eventText = computed(() =>
  props.message.system
    ? t(`events.${props.message.system.event}`, props.message.system.params)
    : "",
);
</script>

<template>
  <!-- A status line written by the system: quiet on purpose, so it informs without burying the conversation. -->
  <p
    v-if="message.kind === 'system'"
    class="flex items-center gap-2 py-1 pl-1 text-[0.8125rem] text-muted"
    data-mm="system-message"
  >
    <span class="h-px w-4 bg-line-strong" aria-hidden="true" />{{ eventText
    }}<time class="ml-1" :datetime="message.createdAt">{{
      relativeTime(message.createdAt, locale)
    }}</time>
  </p>

  <article
    v-else
    class="rounded-md border-l-4 py-2 pl-3 pr-2"
    :class="message.mark ? 'bg-sunken' : 'border-transparent'"
    :style="
      message.mark
        ? {
            borderColor:
              message.mark === 'decision'
                ? 'var(--mm-div-architecture)'
                : 'var(--mm-success)',
          }
        : {}
    "
    data-mm="message"
    :data-mark="message.mark ?? undefined"
  >
    <header class="flex flex-wrap items-baseline gap-x-2 text-[0.8125rem]">
      <span class="font-semibold text-[0.9375rem]">{{
        message.author?.displayName
      }}</span>
      <time class="text-muted" :datetime="message.createdAt">{{
        relativeTime(message.createdAt, locale)
      }}</time>
      <span
        v-if="message.mark"
        class="mm-chip"
        :data-state="message.mark === 'decision' ? 'unknown' : 'ok'"
      >
        <component
          :is="message.mark === 'decision' ? Gavel : CircleCheck"
          :size="13"
          aria-hidden="true"
        />{{ t(`message.${message.mark}`)
        }}<span v-if="message.markedBy" class="font-normal">
          ·
          {{
            t("conversations.message.markedBy", { name: message.markedBy })
          }}</span
        >
      </span>
    </header>
    <p v-if="message.deleted" class="mt-1 text-muted italic">
      {{ t("conversations.message.removed") }}
    </p>
    <div v-else class="mm-prose mt-1" v-html="html" />
    <footer
      v-if="!message.deleted"
      class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]"
    >
      <template v-if="canMark && !message.mark">
        <button
          type="button"
          class="text-muted underline underline-offset-2 hover:text-ink"
          :disabled="busy"
          @click="emit('mark', 'resolution')"
        >
          {{ t("conversations.message.markResolution") }}
        </button>
        <button
          type="button"
          class="text-muted underline underline-offset-2 hover:text-ink"
          :disabled="busy"
          @click="emit('mark', 'decision')"
        >
          {{ t("conversations.message.markDecision") }}
        </button>
      </template>
      <button
        v-if="mine && !message.mark"
        type="button"
        class="inline-flex items-center gap-1 text-muted underline underline-offset-2 hover:text-danger"
        :disabled="busy"
        @click="emit('remove')"
      >
        <Trash2 :size="12" aria-hidden="true" />{{
          t("conversations.message.remove")
        }}
      </button>
      <span v-if="message.mark === 'decision'" class="text-muted">{{
        t("conversations.message.permanent")
      }}</span>
    </footer>
  </article>
</template>
