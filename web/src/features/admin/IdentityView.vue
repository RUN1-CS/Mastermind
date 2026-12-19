<script setup lang="ts">
import { reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import { z } from "zod";
import { OidcProviderSchema, type OidcProvider } from "@mastermind/contracts";
import { apiFetch } from "@/shared/api/client";
import { useAdminAction } from "./useAdminAction";

const { t } = useI18n();
const KEY = ["admin", "providers"];
const ListSchema = z.object({ providers: z.array(OidcProviderSchema) });
const TestSchema = z.object({
  ok: z.boolean(),
  issuer: z.string().optional(),
  message: z.string().optional(),
});
const list = useQuery({
  queryKey: KEY,
  queryFn: ({ signal }) =>
    apiFetch("/admin/oidc-providers", { schema: ListSchema, signal }),
});
const { busy, error, request } = useAdminAction([KEY, ["auth", "providers"]]);

const dialog = ref<HTMLDialogElement | null>(null);
const testResult = ref<Record<string, string>>({});
const redirectBase = window.location.origin;
const blank = () => ({
  id: "",
  name: "",
  issuer: "",
  clientId: "",
  clientSecret: "",
  scopes: "openid email profile",
  allowedDomains: "",
  linkByEmail: false,
  enabled: true,
  hasSecret: false,
  existing: false,
});
const form = reactive(blank());

function open(provider?: OidcProvider) {
  Object.assign(
    form,
    provider
      ? {
          ...blank(),
          ...provider,
          allowedDomains: provider.allowedDomains.join(", "),
          clientSecret: "",
          existing: true,
        }
      : blank(),
  );
  dialog.value?.showModal();
}

async function save() {
  const body = {
    id: form.id,
    name: form.name,
    issuer: form.issuer,
    clientId: form.clientId,
    scopes: form.scopes,
    linkByEmail: form.linkByEmail,
    enabled: form.enabled,
    allowedDomains: form.allowedDomains
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean),
    ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}),
  };
  if (await request("PUT", `/admin/oidc-providers/${form.id}`, body))
    dialog.value?.close();
}

async function test(provider: OidcProvider) {
  const result = await request(
    "POST",
    `/admin/oidc-providers/${provider.id}/test`,
    {},
    TestSchema,
  );
  if (result)
    testResult.value[provider.id] = result.ok
      ? t("admin.identity.testOk", { issuer: result.issuer ?? "" })
      : t("admin.identity.testFailed", { message: result.message ?? "" });
}
function remove(provider: OidcProvider) {
  if (window.confirm(t("admin.common.confirmDelete", { name: provider.name })))
    void request("DELETE", `/admin/oidc-providers/${provider.id}`);
}
</script>

<template>
  <div class="max-w-4xl" data-mm="admin-identity">
    <h1 class="text-2xl font-semibold tracking-tight">
      {{ t("admin.identity.title") }}
    </h1>
    <p class="mt-2 max-w-prose text-muted">{{ t("admin.identity.lead") }}</p>
    <p
      v-if="error && !dialog?.open"
      class="mt-4 rounded-md bg-danger-soft px-4 py-3 text-danger"
      role="alert"
    >
      {{ error }}
    </p>
    <div class="mt-6">
      <button
        type="button"
        class="mm-button"
        data-variant="primary"
        @click="open()"
      >
        {{ t("admin.identity.add") }}
      </button>
    </div>

    <p v-if="list.isPending.value" class="mt-6 text-muted">
      {{ t("shell.loading") }}
    </p>
    <p v-else-if="!list.data.value?.providers.length" class="mt-6 text-muted">
      {{ t("admin.identity.empty") }}
    </p>
    <ul
      v-else
      role="list"
      class="mt-6 grid divide-y divide-line border-y border-line"
    >
      <li
        v-for="provider in list.data.value.providers"
        :key="provider.id"
        class="flex flex-wrap items-center justify-between gap-3 py-3"
      >
        <div class="min-w-0">
          <p class="font-semibold">
            {{ provider.name }}
            <span v-if="!provider.enabled" class="mm-tag ml-1">{{
              t("admin.access.disabled")
            }}</span>
          </p>
          <p class="truncate text-[0.875rem] text-muted">
            {{ provider.issuer }}
          </p>
          <p class="mt-1 text-[0.8125rem] text-muted" role="status">
            {{ testResult[provider.id] }}
          </p>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            :disabled="busy"
            @click="test(provider)"
          >
            {{ t("admin.identity.test") }}
          </button>
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            @click="open(provider)"
          >
            {{ t("admin.common.edit") }}
          </button>
          <button
            type="button"
            class="mm-button"
            data-variant="danger"
            data-size="sm"
            :disabled="busy"
            @click="remove(provider)"
          >
            {{ t("admin.common.delete") }}
          </button>
        </div>
      </li>
    </ul>

    <dialog
      ref="dialog"
      class="mm-dialog"
      :aria-label="
        form.existing ? t('admin.identity.edit') : t('admin.identity.add')
      "
    >
      <form class="grid gap-3" @submit.prevent="save">
        <h2 class="text-lg font-semibold">
          {{
            form.existing ? t("admin.identity.edit") : t("admin.identity.add")
          }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("admin.identity.id") }}</span
          ><input
            v-model="form.id"
            class="mm-input"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            :readonly="form.existing"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.identity.name") }}</span
          ><input v-model="form.name" class="mm-input" required maxlength="60"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.identity.issuer") }}</span
          ><input v-model="form.issuer" type="url" class="mm-input" required
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.identity.clientId") }}</span
          ><input
            v-model="form.clientId"
            class="mm-input"
            required
            autocomplete="off"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.identity.clientSecret") }}</span
          ><input
            v-model="form.clientSecret"
            type="password"
            class="mm-input"
            :required="!form.existing"
            autocomplete="new-password"
          /><small>{{
            form.existing
              ? (form.hasSecret
                  ? `${t("admin.identity.secretStored")}. `
                  : "") + t("admin.identity.secretKeep")
              : ""
          }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.identity.scopes") }}</span
          ><input v-model="form.scopes" class="mm-input" required
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.identity.allowedDomains") }}</span
          ><input v-model="form.allowedDomains" class="mm-input" /><small>{{
            t("admin.identity.allowedDomainsHelp")
          }}</small></label
        >
        <label class="flex items-start gap-2 text-[0.9375rem]"
          ><input
            v-model="form.linkByEmail"
            type="checkbox"
            class="mt-1"
          /><span
            ><span class="font-medium">{{
              t("admin.identity.linkByEmail")
            }}</span
            ><br /><small class="text-muted">{{
              t("admin.identity.linkByEmailHelp")
            }}</small></span
          ></label
        >
        <label class="flex items-center gap-2 text-[0.9375rem]"
          ><input v-model="form.enabled" type="checkbox" />{{
            t("admin.identity.enabled")
          }}</label
        >
        <p v-if="form.id" class="text-[0.8125rem] text-muted">
          {{ t("admin.identity.redirectUri") }}:<br /><code class="break-all"
            >{{ redirectBase }}/api/v1/auth/oidc/{{ form.id }}/callback</code
          >
        </p>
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
