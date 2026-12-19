<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import { LogIn } from "lucide-vue-next";
import { PublicProvidersSchema } from "@mastermind/contracts";
import PreferenceControls from "@/components/layout/PreferenceControls.vue";
import DivisionsBar from "@/components/ui/DivisionsBar.vue";
import { apiFetch } from "@/shared/api/client";

const { t, te } = useI18n();
const route = useRoute();

const providers = useQuery({
  queryKey: ["auth", "providers"],
  queryFn: ({ signal }) =>
    apiFetch("/auth/providers", { schema: PublicProvidersSchema, signal }),
  retry: 0,
});

const returnTo = computed(() => {
  const value = route.query["returnTo"];
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//")
    ? value
    : "/";
});
const errorKey = computed(() => {
  const code = route.query["error"];
  return typeof code === "string" && te(`login.errors.${code}`)
    ? `login.errors.${code}`
    : null;
});
const href = (id: string) =>
  `/api/v1/auth/oidc/${encodeURIComponent(id)}/login?returnTo=${encodeURIComponent(returnTo.value)}`;
</script>

<template>
  <div
    class="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-5 py-10"
    data-mm="login"
  >
    <div>
      <span class="block text-2xl font-semibold tracking-tight">{{
        t("app.name")
      }}</span>
      <DivisionsBar class="mt-1.5 max-w-24" />
    </div>

    <main>
      <h1 class="text-xl font-semibold tracking-tight">
        {{ t("login.title") }}
      </h1>
      <p class="mt-2 text-muted">{{ t("login.lead") }}</p>

      <p
        v-if="errorKey"
        class="mt-5 rounded-md border border-line-strong bg-danger-soft px-4 py-3 text-danger"
        role="alert"
      >
        {{ t(errorKey) }}
      </p>

      <p v-if="providers.isPending.value" class="mt-6 text-muted">
        {{ t("shell.loading") }}
      </p>
      <p
        v-else-if="providers.isError.value"
        class="mt-6 text-danger"
        role="alert"
      >
        {{ t("shell.error") }}
      </p>
      <ul
        v-else-if="providers.data.value?.providers.length"
        role="list"
        class="mt-6 grid gap-2.5"
      >
        <li
          v-for="provider in providers.data.value.providers"
          :key="provider.id"
        >
          <a
            :href="href(provider.id)"
            class="mm-button w-full"
            data-variant="primary"
            data-mm="login-provider"
            ><LogIn :size="16" aria-hidden="true" />{{
              t("login.continueWith", { name: provider.name })
            }}</a
          >
        </li>
      </ul>
      <div v-else class="mt-6 border-l-2 border-line-strong pl-4">
        <p class="font-semibold">{{ t("login.noProvidersTitle") }}</p>
        <p class="mt-1 text-[0.875rem] text-muted">
          {{ t("login.noProvidersBody") }}
        </p>
      </div>
    </main>

    <PreferenceControls />
  </div>
</template>
