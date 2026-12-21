<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import { z } from "zod";
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  LoaderCircle,
  Minus,
} from "lucide-vue-next";
import {
  AdminRepositorySchema,
  CAPABILITY_KEYS,
  ConnectionSchema,
  WebhookSetupSchema,
  type Connection,
  type WebhookSetup,
} from "@mastermind/contracts";
import { useWorkspace } from "@/features/workspace/useWorkspace";
import { relativeTime } from "@/features/work/format";
import { apiFetch } from "@/shared/api/client";
import { useLocalized } from "@/shared/useLocalized";
import { useAdminAction } from "./useAdminAction";

const { t, locale } = useI18n();
const L = useLocalized();
const CONNECTIONS = ["admin", "connections"];
const REPOS = ["admin", "repositories"];
const connections = useQuery({
  queryKey: CONNECTIONS,
  queryFn: ({ signal }) =>
    apiFetch("/admin/connections", {
      schema: z.object({ connections: z.array(ConnectionSchema) }),
      signal,
    }),
  refetchInterval: 15_000,
});
const repositories = useQuery({
  queryKey: REPOS,
  queryFn: ({ signal }) =>
    apiFetch("/admin/repositories", {
      schema: z.object({ repositories: z.array(AdminRepositorySchema) }),
      signal,
    }),
  refetchInterval: 15_000,
});
const { divisions } = useWorkspace();
const { busy, error, request } = useAdminAction([
  CONNECTIONS,
  REPOS,
  ["workspace"],
]);

const dialog = ref<HTMLDialogElement | null>(null);
const notice = ref<string | null>(null);
const webhookDialog = ref<HTMLDialogElement | null>(null);
const setup = ref<(WebhookSetup & { kind: "github" | "gitea" }) | null>(null);
const copied = ref<string | null>(null);
const blank = () => ({
  id: "",
  kind: "gitea" as "github" | "gitea",
  name: "",
  baseUrl: "",
  token: "",
  writeToken: "",
  orgs: "",
});
const form = reactive(blank());
const editing = computed(() => form.id !== "");

function open(connection?: Connection) {
  Object.assign(
    form,
    connection
      ? {
          ...blank(),
          id: connection.id,
          kind: connection.kind,
          name: connection.name,
          baseUrl: connection.baseUrl,
          orgs: connection.orgs.join(", "),
        }
      : blank(),
  );
  dialog.value?.showModal();
}
function onKind() {
  if (form.kind === "github" && !form.baseUrl)
    form.baseUrl = "https://github.com";
}

async function save() {
  const orgs = form.orgs
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const result = editing.value
    ? await request("PATCH", `/admin/connections/${form.id}`, {
        name: form.name,
        orgs,
        ...(form.token ? { token: form.token } : {}),
        ...(form.writeToken ? { writeToken: form.writeToken } : {}),
      })
    : await request("POST", "/admin/connections", {
        kind: form.kind,
        name: form.name,
        baseUrl: form.baseUrl,
        token: form.token,
        orgs,
        ...(form.writeToken ? { writeToken: form.writeToken } : {}),
      });
  if (result) {
    form.token = "";
    form.writeToken = "";
    dialog.value?.close();
  }
}
async function probe(c: Connection) {
  if (await request("POST", `/admin/connections/${c.id}/probe`))
    notice.value = t("admin.integrations.probeOk");
}
async function createWebhook(c: Connection) {
  const result = await request(
    "POST",
    `/admin/connections/${c.id}/webhook-secret`,
    {},
    WebhookSetupSchema,
  );
  if (result) {
    setup.value = { ...result, kind: c.kind };
    copied.value = null;
    webhookDialog.value?.showModal();
  }
}
function removeWebhook(c: Connection) {
  if (window.confirm(t("admin.integrations.webhook.confirmRemove")))
    void request("DELETE", `/admin/connections/${c.id}/webhook-secret`);
}
async function copy(text: string, which: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = which;
  } catch {
    copied.value = null;
  }
}
const webhookState = (c: Connection) =>
  !c.webhookConfigured
    ? "off"
    : !c.lastWebhookAt
      ? "waiting"
      : Date.now() - new Date(c.lastWebhookAt).getTime() < 10 * 60_000
        ? "receiving"
        : "quiet";
function remove(c: Connection) {
  if (window.confirm(t("admin.integrations.confirmDelete", { name: c.name })))
    void request("DELETE", `/admin/connections/${c.id}`);
}

const reposOf = (id: string) =>
  (repositories.data.value?.repositories ?? []).filter(
    (r) => r.connectionId === id,
  );
const chipState = (s: Connection["status"]) =>
  s === "ok"
    ? "ok"
    : s === "probing" || s === "rate_limited"
      ? "pending"
      : s === "disabled"
        ? "unknown"
        : "down";
const chipIcon = {
  ok: CircleCheck,
  pending: LoaderCircle,
  down: CircleAlert,
  unknown: Minus,
} as const;
const visibilityLabel = (v: string) => t(`admin.integrations.${v}`);
const toggleWatcher = (repoId: string, current: string[], divisionId: string) =>
  request("PATCH", `/admin/repositories/${repoId}`, {
    watcherDivisionIds: current.includes(divisionId)
      ? current.filter((d) => d !== divisionId)
      : [...current, divisionId],
  });
</script>

<template>
  <div class="max-w-6xl" data-mm="admin-integrations">
    <h1 class="text-2xl font-semibold tracking-tight">
      {{ t("admin.integrations.title") }}
    </h1>
    <p class="mt-2 max-w-prose text-muted">
      {{ t("admin.integrations.lead") }}
    </p>
    <p
      v-if="error && !dialog?.open"
      class="mt-4 rounded-md bg-danger-soft px-4 py-3 text-danger"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="mt-4 rounded-md bg-success-soft px-4 py-3 text-success"
      role="status"
    >
      {{ notice }}
    </p>
    <div class="mt-6">
      <button
        type="button"
        class="mm-button"
        data-variant="primary"
        @click="open()"
      >
        {{ t("admin.integrations.add") }}
      </button>
    </div>

    <p v-if="connections.isPending.value" class="mt-6 text-muted">
      {{ t("shell.loading") }}
    </p>

    <section
      v-for="c in connections.data.value?.connections ?? []"
      :key="c.id"
      class="mt-8 border-t border-line pt-5"
      :aria-label="c.name"
      data-mm="connection"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {{ c.name }}
            <span class="mm-tag">{{
              c.kind === "github"
                ? t("admin.integrations.kindGithub")
                : t("admin.integrations.kindGitea")
            }}</span>
            <span class="mm-chip" :data-state="chipState(c.status)"
              ><component
                :is="chipIcon[chipState(c.status)]"
                :size="14"
                aria-hidden="true"
                :class="c.status === 'probing' ? 'animate-spin' : ''"
              />{{ t(`admin.integrations.status.${c.status}`) }}</span
            >
          </h2>
          <p class="truncate text-[0.875rem] text-muted">
            {{ c.baseUrl
            }}<template v-if="c.tokenIdentity">
              ·
              {{
                t("admin.integrations.identity", { name: c.tokenIdentity })
              }}</template
            ><template v-if="c.serverVersion">
              ·
              {{
                t("admin.integrations.version", { version: c.serverVersion })
              }}</template
            >
          </p>
          <p class="mt-1 text-[0.8125rem] text-muted">
            {{
              c.lastSuccessAt
                ? t("admin.integrations.lastSuccess", {
                    time: relativeTime(c.lastSuccessAt, locale),
                  })
                : t("admin.integrations.never")
            }}
            <template v-if="c.pausedUntil">
              ·
              {{
                t("admin.integrations.pausedUntil", {
                  time: relativeTime(c.pausedUntil, locale),
                })
              }}</template
            >
            <template v-if="c.rateLimitRemaining !== null">
              ·
              {{
                t("admin.integrations.rateLeft", {
                  count: c.rateLimitRemaining,
                })
              }}</template
            >
          </p>
          <p
            v-if="c.lastError"
            class="mt-1 text-[0.8125rem] text-danger"
            role="status"
          >
            {{ c.lastError }}
          </p>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            :disabled="busy"
            @click="probe(c)"
          >
            {{ t("admin.integrations.probe") }}
          </button>
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            :disabled="busy"
            @click="request('POST', `/admin/connections/${c.id}/discover`)"
          >
            {{ t("admin.integrations.discover") }}
          </button>
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            @click="open(c)"
          >
            {{ t("admin.common.edit") }}
          </button>
          <button
            type="button"
            class="mm-button"
            data-variant="danger"
            data-size="sm"
            :disabled="busy"
            @click="remove(c)"
          >
            {{ t("admin.integrations.delete") }}
          </button>
        </div>
      </div>

      <div class="mt-4">
        <h3 class="text-[0.8125rem] font-semibold tracking-wide text-muted">
          {{ t("admin.integrations.capabilities") }}
        </h3>
        <ul role="list" class="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <li
            v-for="key in CAPABILITY_KEYS"
            :key="key"
            class="flex items-center gap-2 text-[0.875rem]"
          >
            <component
              :is="
                !c.capabilities
                  ? CircleHelp
                  : c.capabilities[key]
                    ? CircleCheck
                    : Minus
              "
              :size="15"
              :class="c.capabilities?.[key] ? 'text-success' : 'text-muted'"
              aria-hidden="true"
            />
            <span>{{ t(`admin.integrations.cap.${key}`) }}</span>
            <span class="text-muted"
              >·
              {{
                !c.capabilities
                  ? t("admin.integrations.capUnknown")
                  : c.capabilities[key]
                    ? t("admin.integrations.capYes")
                    : t("admin.integrations.capNo")
              }}</span
            >
          </li>
        </ul>
        <p
          v-for="note in c.probeNotes"
          :key="note"
          class="mt-1.5 text-[0.8125rem] text-muted"
        >
          {{ note }}
        </p>
      </div>

      <div class="mt-5" data-mm="webhook-status" :data-state="webhookState(c)">
        <h3 class="text-[0.8125rem] font-semibold tracking-wide text-muted">
          {{ t("admin.integrations.webhook.title") }}
        </h3>
        <p class="mt-1.5 text-[0.875rem]">
          {{
            t(`admin.integrations.webhook.${webhookState(c)}`, {
              time: c.lastWebhookAt
                ? relativeTime(c.lastWebhookAt, locale)
                : "",
            })
          }}
        </p>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            :disabled="busy"
            @click="createWebhook(c)"
          >
            {{
              c.webhookConfigured
                ? t("admin.integrations.webhook.newSecret")
                : t("admin.integrations.webhook.setUp")
            }}
          </button>
          <button
            v-if="c.webhookConfigured"
            type="button"
            class="mm-button"
            data-variant="danger"
            data-size="sm"
            :disabled="busy"
            @click="removeWebhook(c)"
          >
            {{ t("admin.integrations.webhook.remove") }}
          </button>
        </div>
      </div>

      <div class="mt-5">
        <h3 class="text-[0.8125rem] font-semibold tracking-wide text-muted">
          {{ t("admin.integrations.repos") }}
        </h3>
        <p v-if="reposOf(c.id).length === 0" class="mt-1.5 text-muted">
          {{ t("admin.integrations.reposEmpty") }}
        </p>
        <div v-else class="mt-1.5 overflow-x-auto">
          <table class="mm-table">
            <thead>
              <tr>
                <th>{{ t("admin.integrations.repo") }}</th>
                <th>{{ t("admin.integrations.division") }}</th>
                <th>{{ t("admin.integrations.watchers") }}</th>
                <th>{{ t("admin.integrations.sync") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in reposOf(c.id)" :key="r.id">
                <td>
                  <a
                    :href="r.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="font-medium hover:underline"
                    >{{ r.fullName }}</a
                  >
                  <span class="mm-tag ml-1.5">{{
                    visibilityLabel(r.visibility)
                  }}</span
                  ><span v-if="r.archived" class="mm-tag ml-1">{{
                    t("admin.integrations.archived")
                  }}</span>
                </td>
                <td>
                  <select
                    class="mm-select min-w-40"
                    :aria-label="t('admin.integrations.division')"
                    :value="r.primaryDivisionId ?? ''"
                    :disabled="busy"
                    @change="
                      request('PATCH', `/admin/repositories/${r.id}`, {
                        primaryDivisionId:
                          ($event.target as HTMLSelectElement).value || null,
                      })
                    "
                  >
                    <option value="">
                      {{ t("admin.integrations.unassigned") }}
                    </option>
                    <option v-for="d in divisions" :key="d.id" :value="d.id">
                      {{ L(d.name) }}
                    </option>
                  </select>
                </td>
                <td>
                  <details>
                    <summary class="cursor-pointer text-[0.875rem] text-muted">
                      {{ r.watcherDivisionIds.length }}
                    </summary>
                    <label
                      v-for="d in divisions"
                      :key="d.id"
                      class="flex items-center gap-2 py-0.5 text-[0.875rem]"
                      ><input
                        type="checkbox"
                        :checked="r.watcherDivisionIds.includes(d.id)"
                        :disabled="busy || d.id === r.primaryDivisionId"
                        @change="
                          toggleWatcher(r.id, r.watcherDivisionIds, d.id)
                        "
                      />{{ L(d.name) }}</label
                    >
                  </details>
                </td>
                <td class="text-[0.8125rem]">
                  <label class="flex items-center gap-2"
                    ><input
                      type="checkbox"
                      :checked="r.syncEnabled"
                      :disabled="busy"
                      @change="
                        request('PATCH', `/admin/repositories/${r.id}`, {
                          syncEnabled: ($event.target as HTMLInputElement)
                            .checked,
                        })
                      "
                    />{{
                      r.syncEnabled
                        ? r.lastSyncedAt
                          ? t("admin.integrations.synced", {
                              time: relativeTime(r.lastSyncedAt, locale),
                            })
                          : t("admin.integrations.sync")
                        : t("admin.integrations.notSynced")
                    }}</label
                  >
                  <p v-if="r.syncEnabled" class="text-muted">
                    {{
                      t("admin.integrations.counts", {
                        prs: r.openPullRequests,
                        issues: r.openIssues,
                      })
                    }}
                  </p>
                  <p v-if="r.lastError" class="text-danger">
                    {{ r.lastError }}
                  </p>
                  <button
                    v-if="r.syncEnabled"
                    type="button"
                    class="mt-1 text-accent underline underline-offset-2"
                    :disabled="busy"
                    @click="request('POST', `/admin/repositories/${r.id}/sync`)"
                  >
                    {{ t("admin.integrations.syncNow") }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <dialog
      ref="webhookDialog"
      class="mm-dialog"
      :aria-label="t('admin.integrations.webhook.dialogTitle')"
      @close="setup = null"
    >
      <div v-if="setup" class="grid gap-3">
        <h2 class="text-lg font-semibold">
          {{ t("admin.integrations.webhook.dialogTitle") }}
        </h2>
        <p
          class="rounded-md bg-warning-soft px-3 py-2 text-[0.875rem] text-warning"
          role="note"
        >
          {{ t("admin.integrations.webhook.once") }}
        </p>
        <p class="text-[0.875rem] text-muted">
          {{
            setup.kind === "github"
              ? t("admin.integrations.webhook.stepsGithub")
              : t("admin.integrations.webhook.stepsGitea")
          }}
          {{ t("admin.integrations.webhook.reach") }}
        </p>
        <div class="mm-field">
          <span>{{ t("admin.integrations.webhook.url") }}</span>
          <div class="flex gap-2">
            <input
              class="mm-input font-[family-name:var(--mm-font-mono)] text-[0.8125rem]"
              readonly
              :value="setup.url"
              @focus="($event.target as HTMLInputElement).select()"
            /><button
              type="button"
              class="mm-button"
              @click="copy(setup.url, 'url')"
            >
              {{
                copied === "url"
                  ? t("admin.integrations.webhook.copied")
                  : t("admin.integrations.webhook.copy")
              }}
            </button>
          </div>
        </div>
        <div class="mm-field">
          <span>{{ t("admin.integrations.webhook.secret") }}</span>
          <div class="flex gap-2">
            <input
              class="mm-input font-[family-name:var(--mm-font-mono)] text-[0.8125rem]"
              readonly
              :value="setup.secret"
              @focus="($event.target as HTMLInputElement).select()"
            /><button
              type="button"
              class="mm-button"
              @click="copy(setup.secret, 'secret')"
            >
              {{
                copied === "secret"
                  ? t("admin.integrations.webhook.copied")
                  : t("admin.integrations.webhook.copy")
              }}
            </button>
          </div>
        </div>
        <p class="text-[0.875rem]">
          {{ t("admin.integrations.webhook.contentType") }}
        </p>
        <div class="mm-field">
          <span>{{ t("admin.integrations.webhook.events") }}</span>
          <p class="flex flex-wrap gap-1">
            <code v-for="event in setup.events" :key="event" class="mm-tag">{{
              event
            }}</code>
          </p>
        </div>
        <div class="flex justify-end">
          <button
            type="button"
            class="mm-button"
            data-variant="primary"
            @click="webhookDialog?.close()"
          >
            {{ t("admin.integrations.webhook.done") }}
          </button>
        </div>
      </div>
    </dialog>

    <dialog
      ref="dialog"
      class="mm-dialog"
      :aria-label="
        editing ? t('admin.integrations.edit') : t('admin.integrations.add')
      "
    >
      <form class="grid gap-3" @submit.prevent="save">
        <h2 class="text-lg font-semibold">
          {{
            editing ? t("admin.integrations.edit") : t("admin.integrations.add")
          }}
        </h2>
        <label v-if="!editing" class="mm-field"
          ><span>{{ t("admin.integrations.kind") }}</span>
          <select v-model="form.kind" class="mm-select" @change="onKind">
            <option value="gitea">
              {{ t("admin.integrations.kindGitea") }}
            </option>
            <option value="github">
              {{ t("admin.integrations.kindGithub") }}
            </option>
          </select></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.integrations.name") }}</span
          ><input v-model="form.name" class="mm-input" required maxlength="60"
        /></label>
        <label v-if="!editing" class="mm-field"
          ><span>{{ t("admin.integrations.baseUrl") }}</span
          ><input
            v-model="form.baseUrl"
            type="url"
            class="mm-input"
            required
            placeholder="https://"
          /><small>{{ t("admin.integrations.baseUrlHelp") }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.integrations.token") }}</span
          ><input
            v-model="form.token"
            type="password"
            class="mm-input"
            :required="!editing"
            autocomplete="new-password"
          /><small>{{
            editing
              ? t("admin.integrations.tokenKeep")
              : t("admin.integrations.tokenHelp")
          }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.integrations.writeToken") }}</span
          ><input
            v-model="form.writeToken"
            type="password"
            class="mm-input"
            autocomplete="new-password"
          /><small>{{ t("admin.integrations.writeTokenHelp") }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.integrations.orgs") }}</span
          ><input v-model="form.orgs" class="mm-input" /><small>{{
            t("admin.integrations.orgsHelp")
          }}</small></label
        >
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="mm-button" @click="dialog?.close()">
            {{ t("admin.common.cancel") }}</button
          ><button
            type="submit"
            class="mm-button"
            data-variant="primary"
            :disabled="busy"
          >
            {{ t("admin.common.save") }}
          </button>
        </div>
      </form>
    </dialog>
  </div>
</template>
