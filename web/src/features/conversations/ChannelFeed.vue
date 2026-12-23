<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useInfiniteQuery } from "@tanstack/vue-query";
import { MessageSquare } from "lucide-vue-next";
import { FeedSchema, type Channel } from "@mastermind/contracts";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useAdminAction } from "@/features/admin/useAdminAction";
import { relativeTime } from "@/features/work/format";
import { apiFetch } from "@/shared/api/client";
import Composer from "./Composer.vue";
import MessageItem from "./MessageItem.vue";
import { useOpenThread } from "./useOpenThread";

const props = defineProps<{ channel: Channel }>();
const { t, locale } = useI18n();
const openThread = useOpenThread();
const { busy, error, request } = useAdminAction([["channel-feed"]]);

const feed = useInfiniteQuery({
  queryKey: computed(() => ["channel-feed", props.channel.id]),
  initialPageParam: undefined as string | undefined,
  queryFn: ({ pageParam, signal }) =>
    apiFetch(
      `/channels/${props.channel.id}/feed?limit=30${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ""}`,
      { schema: FeedSchema, signal },
    ),
  getNextPageParam: (last) => last.nextBefore ?? undefined,
  retry: 0,
});
const items = computed(
  () => feed.data.value?.pages.flatMap((p) => p.items) ?? [],
);
const canPost = computed(() => feed.data.value?.pages[0]?.canPost ?? false);

const composer = ref<InstanceType<typeof Composer> | null>(null);
const starting = ref(false);
const topic = ref({ title: "", body: "" });
async function send(body: string) {
  if (await request("POST", `/channels/${props.channel.id}/messages`, { body }))
    composer.value?.clear();
}
async function startThread() {
  const created = (await request("POST", "/threads", {
    title: topic.value.title,
    channelId: props.channel.id,
    body: topic.value.body,
  })) as { thread: { id: string } } | null;
  if (created) {
    starting.value = false;
    topic.value = { title: "", body: "" };
    await openThread.byId(created.thread.id);
  }
}
</script>

<template>
  <section
    class="mt-8"
    :aria-label="t('hub.tabs.channels')"
    data-mm="channel-feed"
  >
    <p v-if="feed.isPending.value" class="text-muted">
      {{ t("lists.loading") }}
    </p>
    <template v-else>
      <div v-if="canPost" class="mb-6 grid gap-3">
        <Composer
          ref="composer"
          :busy="busy"
          :error="starting ? null : error"
          @send="send"
        />
        <div>
          <button
            v-if="!starting"
            type="button"
            class="text-[0.875rem] font-medium text-accent underline underline-offset-4"
            @click="starting = true"
          >
            {{ t("conversations.feed.newThread") }}
          </button>
          <form
            v-else
            class="grid gap-2 rounded-md border border-line p-3"
            @submit.prevent="startThread"
          >
            <label class="mm-field"
              ><span>{{ t("conversations.feed.threadTitle") }}</span
              ><input
                v-model="topic.title"
                class="mm-input"
                required
                maxlength="200"
            /></label>
            <label class="mm-field"
              ><span>{{ t("conversations.feed.threadBody") }}</span
              ><textarea
                v-model="topic.body"
                class="mm-textarea"
                required
                maxlength="20000"
              />
            </label>
            <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
            <div class="flex gap-2">
              <button
                type="submit"
                class="mm-button"
                data-variant="primary"
                :disabled="busy"
              >
                {{ t("conversations.feed.create") }}</button
              ><button
                type="button"
                class="mm-button"
                @click="starting = false"
              >
                {{ t("conversations.feed.cancel") }}
              </button>
            </div>
          </form>
        </div>
      </div>
      <p v-else class="mb-4 text-[0.875rem] text-muted">
        {{ t("conversations.feed.readOnly") }}
      </p>

      <EmptyState
        v-if="items.length === 0"
        :title="
          canPost
            ? t('conversations.feed.empty')
            : t('conversations.feed.emptyReadOnly')
        "
      />
      <ol v-else class="grid gap-2" role="list">
        <li
          v-for="item in items"
          :key="item.type === 'message' ? item.message.id : item.thread.id"
        >
          <MessageItem
            v-if="item.type === 'message'"
            :message="item.message"
            @remove="request('DELETE', `/messages/${item.message.id}`)"
          />
          <button
            v-else
            type="button"
            class="block w-full rounded-md border border-line bg-surface p-3 text-left hover:bg-sunken"
            data-mm="thread-card"
            @click="openThread.byId(item.thread.id)"
          >
            <span class="flex items-center gap-2 text-[0.8125rem] text-muted"
              ><MessageSquare :size="14" aria-hidden="true" />{{
                t(
                  item.thread.kind === "topic"
                    ? "thread.kindTopic"
                    : item.thread.entityKind === "pull_request"
                      ? "thread.kindPullRequest"
                      : "thread.kindIssue",
                )
              }}
              <span v-if="item.entity"
                >· {{ item.entity.repository.fullName }} #{{
                  item.entity.number
                }}</span
              ><span class="ml-auto">{{
                relativeTime(item.at, locale)
              }}</span></span
            >
            <span class="mt-1 block font-semibold">{{
              item.thread.title
            }}</span>
            <span class="mt-0.5 block text-[0.8125rem] text-muted"
              >{{
                t(
                  item.thread.messageCount === 1
                    ? "feed.reply"
                    : "feed.replies",
                  { count: item.thread.messageCount },
                )
              }}<template v-if="item.thread.resolved">
                · {{ t("conversations.thread.resolved") }}</template
              ></span
            >
          </button>
        </li>
      </ol>
      <button
        v-if="feed.hasNextPage.value"
        type="button"
        class="mm-button mt-3"
        :disabled="feed.isFetchingNextPage.value"
        @click="feed.fetchNextPage()"
      >
        {{ t("conversations.feed.loadEarlier") }}
      </button>
    </template>
  </section>
</template>
