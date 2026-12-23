<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  CircleCheck,
  CircleDot,
  ExternalLink,
  MessageSquare,
} from "lucide-vue-next";
import { ProviderFilterSchema } from "@mastermind/contracts";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useOpenThread } from "@/features/conversations/useOpenThread";
import { useAuthStore } from "@/stores/auth";
import { relativeTime } from "./format";
import { useIssues } from "./useWorkList";
import WorkFooter from "./WorkFooter.vue";
import WorkToolbar from "./WorkToolbar.vue";

const props = defineProps<{ divisionId: string }>();
const { t, locale } = useI18n();
const route = useRoute();
const auth = useAuthStore();
const openThread = useOpenThread();

const STATES = ["open", "closed", "all"] as const;
const state = ref<string>("open");
const search = ref("");
const debounced = ref("");
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(timer);
  timer = setTimeout(() => (debounced.value = value), 300);
});

const provider = computed(() => {
  const p = ProviderFilterSchema.safeParse(route.query["provider"]);
  return p.success && p.data !== "all" ? p.data : undefined;
});
const query = useIssues(
  computed(() => ({
    divisionId: props.divisionId,
    provider: provider.value,
    state: state.value,
    q: debounced.value,
  })),
);
const pages = computed(() => query.data.value?.pages ?? []);
const items = computed(() => pages.value.flatMap((p) => p.items));
const meta = computed(() => pages.value[0]);
const stateLabel = (s: string) =>
  t(`lists.state${s[0]!.toUpperCase()}${s.slice(1)}`);
const filtered = computed(
  () =>
    debounced.value.trim() !== "" ||
    state.value !== "open" ||
    provider.value !== undefined,
);
</script>

<template>
  <section :aria-label="t('hub.tabs.issues')" data-mm="issue-list">
    <WorkToolbar
      v-model:q="search"
      v-model:state="state"
      :states="STATES"
      :state-label="stateLabel"
    />

    <p v-if="query.isPending.value" class="mt-6 text-muted">
      {{ t("lists.loading") }}
    </p>
    <p v-else-if="query.isError.value" class="mt-6 text-danger" role="alert">
      {{ t("shell.error") }}
      <button type="button" class="underline" @click="query.refetch()">
        {{ t("shell.retry") }}
      </button>
    </p>
    <template v-else>
      <EmptyState
        v-if="items.length === 0 && filtered && meta && meta.counts.total > 0"
        class="mt-6"
        :title="t('lists.noMatches')"
      />
      <EmptyState
        v-else-if="items.length === 0"
        class="mt-6"
        :title="t('lists.noItemsTitle')"
        :body="t('lists.emptyIssues')"
      >
        <RouterLink
          v-if="auth.allowsAnywhere('integrations.manage')"
          class="mt-2 inline-block text-[0.9375rem] font-medium text-accent underline underline-offset-4"
          :to="{ name: 'admin-integrations', params: { locale } }"
          >{{ t("lists.setupLink") }}</RouterLink
        >
      </EmptyState>
      <div v-else class="mt-4 overflow-x-auto">
        <table class="mm-table" data-mm="issue-table">
          <thead>
            <tr>
              <th>{{ t("lists.colTitle") }}</th>
              <th>{{ t("lists.colAssignees") }}</th>
              <th>{{ t("lists.colUpdated") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="issue in items"
              :key="issue.id"
              :data-state="issue.state"
              :data-kind="issue.kind"
            >
              <td class="max-w-[38rem]">
                <div class="flex items-start gap-2">
                  <component
                    :is="issue.state === 'open' ? CircleDot : CircleCheck"
                    :size="17"
                    class="mt-0.5 shrink-0"
                    :class="
                      issue.state === 'open' ? 'text-success' : 'text-muted'
                    "
                    :aria-label="stateLabel(issue.state)"
                    role="img"
                  />
                  <div class="min-w-0">
                    <a
                      :href="issue.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-medium hover:underline"
                      >{{ issue.title
                      }}<ExternalLink
                        :size="12"
                        class="ml-1 inline text-muted"
                        aria-hidden="true"
                    /></a>
                    <p class="text-[0.8125rem] text-muted">
                      <span class="mm-tag mr-1.5">{{
                        issue.repository.provider === "github"
                          ? t("lists.providerGithub")
                          : t("lists.providerGitea")
                      }}</span
                      >{{ issue.repository.fullName }} #{{ issue.number }} ·
                      {{ issue.author.displayName || issue.author.login
                      }}<span v-if="issue.milestone">
                        · {{ issue.milestone }}</span
                      >
                    </p>
                    <p
                      v-if="issue.labels.length"
                      class="mt-1 flex flex-wrap gap-1"
                    >
                      <span
                        v-for="label in issue.labels"
                        :key="label"
                        class="mm-tag"
                        >{{ label }}</span
                      >
                    </p>
                    <button
                      type="button"
                      class="mt-1.5 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent underline underline-offset-4"
                      data-mm="discuss"
                      @click="openThread(issue.id)"
                    >
                      <MessageSquare :size="13" aria-hidden="true" />{{
                        issue.thread
                          ? t("thread.openThread", {
                              count: issue.thread.messageCount,
                            })
                          : t("thread.discuss")
                      }}
                    </button>
                  </div>
                </div>
              </td>
              <td>
                {{
                  issue.assignees
                    .map((a) => a.displayName || a.login)
                    .join(", ") || "–"
                }}
              </td>
              <td class="whitespace-nowrap text-muted">
                {{ relativeTime(issue.updatedAt, locale) }}
              </td>
            </tr>
          </tbody>
        </table>
        <button
          v-if="query.hasNextPage.value"
          type="button"
          class="mm-button mt-3"
          :disabled="query.isFetchingNextPage.value"
          @click="query.fetchNextPage()"
        >
          {{
            query.isFetchingNextPage.value
              ? t("lists.loading")
              : t("lists.loadMore")
          }}
        </button>
      </div>
      <WorkFooter
        v-if="meta"
        :counts="meta.counts"
        :last-synced-at="meta.lastSyncedAt"
        :providers="meta.providers"
      />
    </template>
  </section>
</template>
