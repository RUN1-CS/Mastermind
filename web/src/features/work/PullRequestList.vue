<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  CircleAlert,
  CircleCheck,
  CircleMinus,
  ExternalLink,
  GitMerge,
  MessageSquare,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
} from "lucide-vue-next";
import { ProviderFilterSchema } from "@mastermind/contracts";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useOpenThread } from "@/features/conversations/useOpenThread";
import { useAuthStore } from "@/stores/auth";
import { checksState, relativeTime, reviewSummary } from "./format";
import { usePullRequests } from "./useWorkList";
import WorkFooter from "./WorkFooter.vue";
import WorkToolbar from "./WorkToolbar.vue";

const props = defineProps<{ divisionId: string }>();
const { t, locale } = useI18n();
const route = useRoute();
const auth = useAuthStore();
const openThread = useOpenThread();

const STATES = ["open", "draft", "merged", "closed", "all"] as const;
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
const filters = computed(() => ({
  divisionId: props.divisionId,
  provider: provider.value,
  state: state.value,
  q: debounced.value,
}));
const query = usePullRequests(filters);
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

const stateIcon = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
} as const;
const checkIcon = {
  none: CircleMinus,
  failing: CircleAlert,
  pending: LoaderCircle,
  passing: CircleCheck,
} as const;
const reviewKey = {
  changes_requested: "reviewChanges",
  approved: "reviewApproved",
  pending: "reviewPending",
  commented: "reviewCommented",
  none: "",
} as const;
</script>

<template>
  <section :aria-label="t('hub.tabs.prs')" data-mm="pull-request-list">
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
        :body="t('lists.emptyPrs')"
      >
        <RouterLink
          v-if="auth.allowsAnywhere('integrations.manage')"
          class="mt-2 inline-block text-[0.9375rem] font-medium text-accent underline underline-offset-4"
          :to="{ name: 'admin-integrations', params: { locale } }"
          >{{ t("lists.setupLink") }}</RouterLink
        >
      </EmptyState>
      <div v-else class="mt-4 overflow-x-auto">
        <table class="mm-table" data-mm="pr-table">
          <thead>
            <tr>
              <th>{{ t("lists.colTitle") }}</th>
              <th>{{ t("lists.colAuthor") }}</th>
              <th>{{ t("lists.colChecks") }}</th>
              <th>{{ t("lists.colSize") }}</th>
              <th>{{ t("lists.colUpdated") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="pr in items" :key="pr.id" :data-state="pr.state">
              <td class="max-w-[34rem]">
                <div class="flex items-start gap-2">
                  <component
                    :is="stateIcon[pr.state]"
                    :size="17"
                    class="mt-0.5 shrink-0"
                    :class="
                      pr.state === 'merged'
                        ? 'text-[var(--mm-div-architecture)]'
                        : pr.state === 'open'
                          ? 'text-success'
                          : 'text-muted'
                    "
                    :aria-label="stateLabel(pr.state)"
                    role="img"
                  />
                  <div class="min-w-0">
                    <a
                      :href="pr.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-medium hover:underline"
                      >{{ pr.title
                      }}<ExternalLink
                        :size="12"
                        class="ml-1 inline text-muted"
                        aria-hidden="true"
                    /></a>
                    <p class="text-[0.8125rem] text-muted">
                      <span class="mm-tag mr-1.5">{{
                        pr.repository.provider === "github"
                          ? t("lists.providerGithub")
                          : t("lists.providerGitea")
                      }}</span
                      >{{ pr.repository.fullName }} #{{ pr.number }}
                      <span v-if="reviewKey[reviewSummary(pr.reviewers)]">
                        ·
                        {{
                          t(`lists.${reviewKey[reviewSummary(pr.reviewers)]}`)
                        }}</span
                      >
                    </p>
                    <p
                      v-if="pr.labels.length"
                      class="mt-1 flex flex-wrap gap-1"
                    >
                      <span
                        v-for="label in pr.labels"
                        :key="label"
                        class="mm-tag"
                        >{{ label }}</span
                      >
                    </p>
                    <button
                      type="button"
                      class="mt-1.5 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent underline underline-offset-4"
                      data-mm="discuss"
                      @click="openThread(pr.id)"
                    >
                      <MessageSquare :size="13" aria-hidden="true" />{{
                        pr.thread
                          ? t("conversations.thread.openThread", {
                              count: pr.thread.messageCount,
                            })
                          : t("conversations.thread.discuss")
                      }}
                    </button>
                  </div>
                </div>
              </td>
              <td class="whitespace-nowrap">
                {{ pr.author.displayName || pr.author.login }}
              </td>
              <td>
                <span
                  class="inline-flex items-center gap-1.5"
                  :title="
                    t('lists.checksTitle', {
                      passing: pr.checksSummary.passing,
                      failing: pr.checksSummary.failing,
                      pending: pr.checksSummary.pending,
                    })
                  "
                  :class="{
                    'text-danger': checksState(pr.checksSummary) === 'failing',
                    'text-success': checksState(pr.checksSummary) === 'passing',
                    'text-muted': ['none', 'pending'].includes(
                      checksState(pr.checksSummary),
                    ),
                  }"
                >
                  <component
                    :is="checkIcon[checksState(pr.checksSummary)]"
                    :size="15"
                    :class="
                      checksState(pr.checksSummary) === 'pending'
                        ? 'animate-spin'
                        : ''
                    "
                    aria-hidden="true"
                  />
                  <template v-if="pr.checksSummary.total"
                    >{{ pr.checksSummary.passing }}/{{
                      pr.checksSummary.total
                    }}</template
                  >
                  <template v-else>{{ t("lists.checksNone") }}</template>
                </span>
              </td>
              <td
                class="whitespace-nowrap font-[family-name:var(--mm-font-mono)] text-[0.8125rem]"
              >
                <span class="text-success">+{{ pr.additions }}</span>
                <span class="text-danger">−{{ pr.deletions }}</span
                ><span class="block text-muted">{{
                  t("lists.files", { count: pr.changedFiles })
                }}</span>
              </td>
              <td class="whitespace-nowrap text-muted">
                {{ relativeTime(pr.updatedAt, locale) }}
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
        show-checks-note
      />
    </template>
  </section>
</template>
