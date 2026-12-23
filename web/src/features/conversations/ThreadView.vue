<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import { z } from "zod";
import {
  ArrowLeft,
  ShieldAlert,
  Share2,
  UserPlus,
  UserCheck,
} from "lucide-vue-next";
import {
  ThreadDetailSchema,
  type ActionState,
  type Message,
} from "@mastermind/contracts";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useAdminAction } from "@/features/admin/useAdminAction";
import { useWorkspace } from "@/features/workspace/useWorkspace";
import { ApiRequestError, apiFetch } from "@/shared/api/client";
import { useLocalized } from "@/shared/useLocalized";
import Composer from "./Composer.vue";
import EntityCard from "./EntityCard.vue";
import MessageItem from "./MessageItem.vue";

const { t } = useI18n();
const L = useLocalized();
const route = useRoute();
const id = computed(() => String(route.params["threadId"]));
const key = computed(() => ["thread", id.value]);
const query = useQuery({
  queryKey: key,
  queryFn: ({ signal }) =>
    apiFetch(`/threads/${id.value}`, { schema: ThreadDetailSchema, signal }),
  retry: 0,
});
const detail = computed(() => query.data.value);
const { channels, divisions } = useWorkspace();
const { busy, error, request } = useAdminAction([
  ["thread"],
  ["channel-feed"],
  ["pull-requests"],
  ["issues"],
]);

const composer = ref<InstanceType<typeof Composer> | null>(null);
const bottom = ref<HTMLElement | null>(null);
const dialogs = reactive({
  review: null as HTMLDialogElement | null,
  assign: null as HTMLDialogElement | null,
  share: null as HTMLDialogElement | null,
  escalate: null as HTMLDialogElement | null,
});
const form = reactive({
  login: "",
  channelId: "",
  reason: "",
  ownerUserId: "",
  nextAction: "",
});
const people = useQuery({
  queryKey: ["people"],
  queryFn: () =>
    apiFetch("/people", {
      schema: z.object({
        people: z.array(z.object({ id: z.string(), displayName: z.string() })),
      }),
    }),
  staleTime: 60_000,
});

const provider = computed(() =>
  detail.value?.entity
    ? t(
        detail.value.entity.repository.provider === "github"
          ? "lists.providerGithub"
          : "lists.providerGitea",
      )
    : "",
);
const kindLabel = computed(() =>
  detail.value?.thread.kind === "topic"
    ? t("conversations.thread.kindTopic")
    : detail.value?.thread.entityKind === "pull_request"
      ? t("conversations.thread.kindPullRequest")
      : t("conversations.thread.kindIssue"),
);
const shareTargets = computed(() =>
  channels.value.filter(
    (c) => !c.archived && !detail.value?.thread.channelIds.includes(c.id),
  ),
);
const channelLabel = (c: {
  name: { en: string; ja: string };
  divisionId: string | null;
}) =>
  `#${L(c.name)}${c.divisionId ? ` · ${L(divisions.value.find((d) => d.id === c.divisionId)?.name ?? { en: "", ja: "" })}` : ""}`;

const reason = (state: ActionState) =>
  state === "ok" || state === "not_applicable" ? "" : t(`actions.${state}`);
const unreadable = computed(
  () =>
    query.error.value instanceof ApiRequestError &&
    query.error.value.status === 404,
);

async function send(body: string) {
  if (await request("POST", `/threads/${id.value}/messages`, { body })) {
    composer.value?.clear();
    await nextTick();
    bottom.value?.scrollIntoView({ block: "end" });
  }
}
const mark = (m: Message, kind: "resolution" | "decision") => {
  if (
    kind !== "decision" ||
    window.confirm(t("conversations.message.permanent"))
  )
    void request("POST", `/messages/${m.id}/mark`, { mark: kind });
};
const remove = (m: Message) => {
  if (window.confirm(t("conversations.message.confirmRemove")))
    void request("DELETE", `/messages/${m.id}`);
};
const open = (name: keyof typeof dialogs) => {
  error.value = null;
  Object.assign(form, {
    login: "",
    channelId: "",
    reason: "",
    ownerUserId: "",
    nextAction: "",
  });
  dialogs[name]?.showModal();
};
async function submit(name: keyof typeof dialogs) {
  const entity = detail.value?.entity;
  const result =
    name === "review"
      ? await request(
          "POST",
          `/entities/${entity?.id}/actions/request-review`,
          { login: form.login },
        )
      : name === "assign"
        ? await request("POST", `/entities/${entity?.id}/actions/assign`, {
            login: form.login,
          })
        : name === "share"
          ? await request("POST", `/threads/${id.value}/share`, {
              channelId: form.channelId,
            })
          : await request("POST", `/threads/${id.value}/escalate`, {
              reason: form.reason,
              ownerUserId: form.ownerUserId,
              nextAction: form.nextAction,
            });
  if (result) dialogs[name]?.close();
}
</script>

<template>
  <p v-if="query.isPending.value" class="text-muted">
    {{ t("shell.loading") }}
  </p>
  <EmptyState
    v-else-if="unreadable || !detail"
    :title="t('conversations.thread.notFound')"
  />
  <article
    v-else
    class="max-w-3xl"
    data-mm="thread"
    :data-kind="detail.thread.kind"
  >
    <button
      type="button"
      class="mm-button"
      data-size="sm"
      @click="$router.back()"
    >
      <ArrowLeft :size="14" aria-hidden="true" />{{
        t("conversations.thread.back")
      }}
    </button>
    <header class="mt-4">
      <p class="flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted">
        <span>{{ kindLabel }}</span>
        <span v-if="detail.thread.resolved" class="mm-chip" data-state="ok"
          ><span>{{ t("conversations.thread.resolved") }}</span></span
        >
        <span
          v-if="detail.thread.decisionCount"
          class="mm-chip"
          data-state="unknown"
          >{{
            t(
              detail.thread.decisionCount === 1
                ? "thread.decision"
                : "thread.decisions",
              { count: detail.thread.decisionCount },
            )
          }}</span
        >
      </p>
      <h1 class="mt-1 text-2xl font-semibold tracking-tight">
        {{ detail.thread.title }}
      </h1>
    </header>

    <div class="mt-4">
      <EntityCard v-if="detail.entity" :entity="detail.entity as never" />
      <p
        v-else-if="detail.thread.entityId"
        class="border-l-2 border-line-strong pl-3 text-[0.875rem] text-muted"
      >
        {{ t("conversations.thread.noEntity") }}
      </p>
    </div>

    <div
      v-if="detail.entity || detail.thread.kind === 'topic'"
      class="mt-3 flex flex-wrap gap-2"
      data-mm="thread-actions"
    >
      <template v-if="detail.entity">
        <button
          v-if="detail.actions.requestReview !== 'not_applicable'"
          type="button"
          class="mm-button"
          data-size="sm"
          :disabled="detail.actions.requestReview !== 'ok'"
          :title="reason(detail.actions.requestReview)"
          @click="open('review')"
        >
          <UserCheck :size="14" aria-hidden="true" />{{
            t("conversations.actions.requestReview")
          }}
        </button>
        <button
          v-if="detail.actions.assign !== 'not_applicable'"
          type="button"
          class="mm-button"
          data-size="sm"
          :disabled="detail.actions.assign !== 'ok'"
          :title="reason(detail.actions.assign)"
          @click="open('assign')"
        >
          <UserPlus :size="14" aria-hidden="true" />{{
            t("conversations.actions.assign")
          }}
        </button>
      </template>
      <button
        type="button"
        class="mm-button"
        data-size="sm"
        @click="open('share')"
      >
        <Share2 :size="14" aria-hidden="true" />{{
          t("conversations.actions.share")
        }}
      </button>
      <button
        type="button"
        class="mm-button"
        data-size="sm"
        :disabled="detail.actions.escalate !== 'ok'"
        :title="reason(detail.actions.escalate)"
        @click="open('escalate')"
      >
        <ShieldAlert :size="14" aria-hidden="true" />{{
          t("conversations.actions.escalate")
        }}
      </button>
    </div>
    <p
      v-for="state in [detail.actions.requestReview, detail.actions.assign]
        .filter((s) => s === 'no_write_token' || s === 'unsupported')
        .slice(0, 1)"
      :key="state"
      class="mt-1.5 text-[0.8125rem] text-muted"
    >
      {{ reason(state) }}
    </p>
    <p
      v-if="error && !Object.values(dialogs).some((d) => d?.open)"
      class="mt-3 text-danger"
      role="alert"
    >
      {{ error }}
    </p>

    <section
      class="mt-6 grid gap-2"
      aria-live="polite"
      data-mm="thread-messages"
    >
      <MessageItem
        v-for="m in detail.messages"
        :key="m.id"
        :message="m"
        :can-mark="detail.canPost && m.kind === 'user' && !m.deleted"
        :busy="busy"
        @mark="(k) => mark(m, k)"
        @remove="remove(m)"
      />
      <div ref="bottom" />
    </section>

    <div class="mt-5">
      <Composer
        v-if="detail.canPost"
        ref="composer"
        :busy="busy"
        :error="error"
        @send="send"
      />
      <p v-else class="text-[0.875rem] text-muted">
        {{ t("conversations.feed.readOnly") }}
      </p>
    </div>

    <dialog
      v-for="name in ['review', 'assign'] as const"
      :key="name"
      :ref="(el) => (dialogs[name] = el as HTMLDialogElement)"
      class="mm-dialog"
      :aria-label="
        name === 'review'
          ? t('conversations.actions.requestReview')
          : t('conversations.actions.assign')
      "
    >
      <form class="grid gap-3" @submit.prevent="submit(name)">
        <h2 class="text-lg font-semibold">
          {{
            name === "review"
              ? t("conversations.actions.requestReview")
              : t("conversations.actions.assign")
          }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("conversations.actions.login", { provider }) }}</span
          ><input
            v-model="form.login"
            class="mm-input"
            required
            autocomplete="off"
          /><small>{{ t("conversations.actions.loginHelp") }}</small></label
        >
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="mm-button"
            @click="dialogs[name]?.close()"
          >
            {{ t("conversations.actions.cancel") }}</button
          ><button
            type="submit"
            class="mm-button"
            data-variant="primary"
            :disabled="busy"
          >
            {{ t("conversations.actions.submit") }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      :ref="(el) => (dialogs.share = el as HTMLDialogElement)"
      class="mm-dialog"
      :aria-label="t('conversations.actions.share')"
    >
      <form class="grid gap-3" @submit.prevent="submit('share')">
        <h2 class="text-lg font-semibold">
          {{ t("conversations.actions.share") }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("conversations.actions.shareTo") }}</span
          ><select v-model="form.channelId" class="mm-select" required>
            <option value="" disabled>
              {{ t("conversations.actions.choose") }}
            </option>
            <option v-for="c in shareTargets" :key="c.id" :value="c.id">
              {{ channelLabel(c) }}
            </option>
          </select></label
        >
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="mm-button"
            @click="dialogs.share?.close()"
          >
            {{ t("conversations.actions.cancel") }}</button
          ><button
            type="submit"
            class="mm-button"
            data-variant="primary"
            :disabled="busy"
          >
            {{ t("conversations.actions.submit") }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog
      :ref="(el) => (dialogs.escalate = el as HTMLDialogElement)"
      class="mm-dialog"
      :aria-label="t('conversations.actions.escalate')"
    >
      <form class="grid gap-3" @submit.prevent="submit('escalate')">
        <h2 class="text-lg font-semibold">
          {{ t("conversations.actions.escalate") }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("conversations.actions.reason") }}</span
          ><textarea
            v-model="form.reason"
            class="mm-textarea"
            required
            maxlength="1000"
          />
        </label>
        <label class="mm-field"
          ><span>{{ t("conversations.actions.owner") }}</span
          ><select v-model="form.ownerUserId" class="mm-select" required>
            <option value="" disabled>
              {{ t("conversations.actions.choose") }}
            </option>
            <option
              v-for="p in people.data.value?.people ?? []"
              :key="p.id"
              :value="p.id"
            >
              {{ p.displayName }}
            </option>
          </select></label
        >
        <label class="mm-field"
          ><span>{{ t("conversations.actions.nextAction") }}</span
          ><textarea
            v-model="form.nextAction"
            class="mm-textarea"
            required
            maxlength="1000"
          />
        </label>
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="mm-button"
            @click="dialogs.escalate?.close()"
          >
            {{ t("conversations.actions.cancel") }}</button
          ><button
            type="submit"
            class="mm-button"
            data-variant="primary"
            :disabled="busy"
          >
            {{ t("conversations.actions.submit") }}
          </button>
        </div>
      </form>
    </dialog>
  </article>
</template>
