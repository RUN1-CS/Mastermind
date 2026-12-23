<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  CircleAlert,
  CircleCheck,
  CircleDot,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
  CircleMinus,
} from "lucide-vue-next";
import type { IssueListItem, PullRequestListItem } from "@mastermind/contracts";
import {
  checksState,
  relativeTime,
  reviewSummary,
} from "@/features/work/format";

const props = defineProps<{
  entity: (PullRequestListItem | IssueListItem) & {
    entityKind: "pull_request" | "issue";
  };
}>();
const { t, locale } = useI18n();

const pr = computed(() =>
  props.entity.entityKind === "pull_request"
    ? (props.entity as PullRequestListItem)
    : null,
);
const provider = computed(() =>
  t(
    props.entity.repository.provider === "github"
      ? "lists.providerGithub"
      : "lists.providerGitea",
  ),
);
const stateLabel = (s: string) =>
  t(`lists.state${s[0]!.toUpperCase()}${s.slice(1)}`);
const icon = computed(() => {
  const state = props.entity.state;
  return (
    (
      {
        open: pr.value ? GitPullRequest : CircleDot,
        draft: GitPullRequestDraft,
        merged: GitMerge,
        closed: pr.value ? GitPullRequestClosed : CircleCheck,
      } as Record<string, typeof CircleDot>
    )[state] ?? CircleDot
  );
});
const checks = computed(() =>
  pr.value ? checksState(pr.value.checksSummary) : "none",
);
const checkIcon = {
  none: CircleMinus,
  failing: CircleAlert,
  pending: LoaderCircle,
  passing: CircleCheck,
} as const;
const reviewLabel: Record<string, string> = {
  approved: "lists.reviewApproved",
  changes_requested: "lists.reviewChanges",
  commented: "lists.reviewCommented",
  pending: "lists.reviewPending",
  dismissed: "lists.reviewDismissed",
};
</script>

<template>
  <section
    class="rounded-lg border border-line bg-surface p-4"
    data-mm="entity-card"
    :data-kind="entity.entityKind"
    :data-state="entity.state"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p
          class="flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted"
        >
          <span class="mm-tag">{{ provider }}</span
          ><span>{{ entity.repository.fullName }} #{{ entity.number }}</span>
          <span
            class="mm-chip"
            :data-state="
              entity.state === 'open'
                ? 'ok'
                : entity.state === 'merged'
                  ? 'unknown'
                  : 'pending'
            "
            ><component :is="icon" :size="14" aria-hidden="true" />{{
              stateLabel(entity.state)
            }}</span
          >
        </p>
        <a
          :href="entity.url"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1 inline-block text-lg font-semibold hover:underline"
          >{{ entity.title
          }}<ExternalLink
            :size="14"
            class="ml-1.5 inline text-muted"
            aria-hidden="true"
          /><span class="sr-only">
            — {{ t("conversations.thread.openOn", { provider }) }}</span
          ></a
        >
      </div>
      <p class="text-[0.8125rem] text-muted">
        {{ relativeTime(entity.updatedAt, locale) }}
      </p>
    </div>

    <dl
      v-if="pr"
      class="mt-3 grid gap-x-6 gap-y-2 text-[0.875rem] sm:grid-cols-3"
    >
      <div>
        <dt class="text-[0.75rem] font-semibold tracking-wide text-muted">
          {{ t("conversations.thread.checks") }}
        </dt>
        <dd
          class="mt-0.5 inline-flex items-center gap-1.5"
          :class="{
            'text-danger': checks === 'failing',
            'text-success': checks === 'passing',
            'text-muted': checks === 'none' || checks === 'pending',
          }"
        >
          <component
            :is="checkIcon[checks]"
            :size="15"
            :class="checks === 'pending' ? 'animate-spin' : ''"
            aria-hidden="true"
          />
          <template v-if="pr.checksSummary.total">{{
            t("lists.checksTitle", pr.checksSummary)
          }}</template
          ><template v-else>{{ t("lists.checksNone") }}</template>
        </dd>
      </div>
      <div>
        <dt class="text-[0.75rem] font-semibold tracking-wide text-muted">
          {{ t("lists.colSize") }}
        </dt>
        <dd
          class="mt-0.5 font-[family-name:var(--mm-font-mono)] text-[0.8125rem]"
        >
          <span class="text-success">+{{ pr.additions }}</span>
          <span class="text-danger">−{{ pr.deletions }}</span> ·
          {{ t("lists.files", { count: pr.changedFiles }) }}
        </dd>
      </div>
      <div>
        <dt class="text-[0.75rem] font-semibold tracking-wide text-muted">
          {{ t("conversations.thread.reviewers") }}
        </dt>
        <dd class="mt-0.5">
          <span v-if="!pr.reviewers.length" class="text-muted">{{
            t("conversations.thread.noReviewers")
          }}</span>
          <span
            v-for="r in pr.reviewers"
            :key="r.person.login"
            class="mr-2 inline-block"
            >{{ r.person.displayName || r.person.login }}
            <span class="text-muted"
              >({{ t(reviewLabel[r.state] ?? "lists.reviewPending") }})</span
            ></span
          >
          <span class="hidden">{{ reviewSummary(pr.reviewers) }}</span>
        </dd>
      </div>
    </dl>
    <p v-else-if="'assignees' in entity" class="mt-3 text-[0.875rem]">
      <span class="text-[0.75rem] font-semibold tracking-wide text-muted">{{
        t("lists.colAssignees")
      }}</span
      ><br />{{
        entity.assignees.map((a) => a.displayName || a.login).join(", ") || "–"
      }}
    </p>

    <p
      v-if="entity.labels.length || entity.milestone"
      class="mt-3 flex flex-wrap items-center gap-1"
    >
      <span v-for="label in entity.labels" :key="label" class="mm-tag">{{
        label
      }}</span
      ><span v-if="entity.milestone" class="mm-tag">{{
        entity.milestone
      }}</span>
    </p>
  </section>
</template>
