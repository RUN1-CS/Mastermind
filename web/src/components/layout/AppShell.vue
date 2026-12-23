<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { LogOut, Menu, Search, X } from "lucide-vue-next";
import { ProviderFilterSchema } from "@mastermind/contracts";
import CommandPalette from "@/components/layout/CommandPalette.vue";
import PreferenceControls from "@/components/layout/PreferenceControls.vue";
import LiveIndicator from "@/components/layout/LiveIndicator.vue";
import ProviderFilter from "@/components/layout/ProviderFilter.vue";
import DivisionsBar from "@/components/ui/DivisionsBar.vue";
import { useWorkspace } from "@/features/workspace/useWorkspace";
import { divisionIcon } from "@/shared/icons";
import { useCommandPalette } from "@/shared/useCommandPalette";
import { useLiveUpdates } from "@/shared/useLiveUpdates";
import { useLocalized } from "@/shared/useLocalized";
import { useAuthStore } from "@/stores/auth";

const { t, locale } = useI18n();
const L = useLocalized();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const palette = useCommandPalette();
const live = useLiveUpdates();
const { divisions, channelsOf, workspaceChannels } = useWorkspace();

const navOpen = ref(false);
watch(
  () => route.fullPath,
  () => (navOpen.value = false),
);

// Links keep the chosen Git provider, so the filter follows you around.
const keepQuery = computed(() => {
  const provider = ProviderFilterSchema.safeParse(route.query["provider"]);
  return provider.success && provider.data !== "all"
    ? { provider: provider.data }
    : {};
});
const currentSlug = computed(() =>
  typeof route.params["divisionSlug"] === "string"
    ? route.params["divisionSlug"]
    : null,
);
const currentTab = computed(() =>
  typeof route.params["tab"] === "string" ? route.params["tab"] : undefined,
);

function onShortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    palette.show();
  }
}
onMounted(() => window.addEventListener("keydown", onShortcut));
onBeforeUnmount(() => window.removeEventListener("keydown", onShortcut));

async function signOut() {
  await auth.signOut();
  await router.push({ name: "login", params: { locale: locale.value } });
}
</script>

<template>
  <a class="mm-skip-link" href="#main">{{ t("app.skipToContent") }}</a>

  <header
    class="sticky top-0 z-20 border-b border-line bg-surface"
    data-mm="app-header"
  >
    <div class="flex items-center gap-3 px-3 py-2.5 sm:px-5">
      <button
        type="button"
        class="mm-button md:hidden"
        data-size="sm"
        :aria-label="t('nav.menu')"
        :aria-expanded="navOpen"
        aria-controls="side-nav"
        @click="navOpen = !navOpen"
      >
        <component :is="navOpen ? X : Menu" :size="16" aria-hidden="true" />
      </button>
      <RouterLink
        :to="{ name: 'overview', params: { locale }, query: keepQuery }"
        class="block w-fit shrink-0"
      >
        <span class="block text-lg font-semibold tracking-tight">{{
          t("app.name")
        }}</span>
        <DivisionsBar class="mt-0.5" />
      </RouterLink>

      <button
        type="button"
        class="mm-button ml-2 hidden min-w-0 flex-1 justify-start text-muted sm:inline-flex md:max-w-sm"
        data-mm="palette-trigger"
        @click="palette.show()"
      >
        <Search :size="15" aria-hidden="true" />
        <span class="truncate font-normal">{{ t("shell.search") }}</span>
        <kbd class="ml-auto rounded border border-line px-1.5 text-[0.6875rem]"
          >Ctrl K</kbd
        >
      </button>
      <button
        type="button"
        class="mm-button sm:hidden"
        data-size="sm"
        :aria-label="t('shell.searchShort')"
        @click="palette.show()"
      >
        <Search :size="16" aria-hidden="true" />
      </button>

      <LiveIndicator class="ml-auto lg:ml-0" :status="live.status.value" />
      <div class="hidden items-center gap-2 lg:ml-auto lg:flex">
        <ProviderFilter />
        <PreferenceControls />
      </div>
      <button
        v-if="auth.me"
        type="button"
        class="mm-button"
        data-size="sm"
        :title="t('shell.signedInAs', { name: auth.me.user.displayName })"
        @click="signOut"
      >
        <LogOut :size="15" aria-hidden="true" />
        <span class="hidden xl:inline">{{ t("shell.signOut") }}</span>
        <span class="sr-only xl:hidden">{{ t("shell.signOut") }}</span>
      </button>
    </div>
    <div
      class="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 lg:hidden"
    >
      <ProviderFilter /><PreferenceControls />
    </div>
  </header>

  <div class="md:grid md:grid-cols-[17rem_1fr]">
    <nav
      id="side-nav"
      :aria-label="t('nav.menu')"
      data-mm="side-nav"
      class="border-r border-line bg-surface px-3 py-4 md:sticky md:top-[3.6rem] md:block md:h-[calc(100dvh-3.6rem)] md:overflow-y-auto"
      :class="navOpen ? 'block' : 'hidden'"
    >
      <RouterLink
        class="mm-nav-link"
        :to="{ name: 'overview', params: { locale }, query: keepQuery }"
        >{{ t("nav.overview") }}</RouterLink
      >

      <p
        class="mt-5 mb-1 px-2.5 text-[0.75rem] font-semibold tracking-wide text-muted"
      >
        {{ t("nav.divisions") }}
      </p>
      <ul role="list" class="grid gap-0.5">
        <li v-for="division in divisions" :key="division.id">
          <RouterLink
            class="mm-nav-link"
            :style="{ '--mm-division-accent': division.accent }"
            data-mm="division-link"
            :data-division="division.key"
            :to="{
              name: 'division',
              params: { locale, divisionSlug: division.slug, tab: currentTab },
              query: keepQuery,
            }"
            :aria-current="currentSlug === division.slug ? 'page' : undefined"
          >
            <component
              :is="divisionIcon(division.icon)"
              :size="16"
              :style="{ color: division.accent }"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">{{ L(division.name) }}</span>
            <span v-if="division.archived" class="mm-tag">{{
              t("shell.archived")
            }}</span>
          </RouterLink>
          <ul
            v-if="currentSlug === division.slug"
            role="list"
            class="mt-0.5 mb-1 ml-5 grid gap-0.5 border-l border-line pl-2"
          >
            <li v-for="channel in channelsOf(division.id)" :key="channel.id">
              <RouterLink
                class="mm-nav-link min-h-8 text-[0.875rem]"
                :to="{
                  name: 'division-channel',
                  params: {
                    locale,
                    divisionSlug: division.slug,
                    channelSlug: channel.slug,
                  },
                  query: keepQuery,
                }"
              >
                <span class="text-muted" aria-hidden="true">#</span
                ><span class="min-w-0 flex-1">{{ L(channel.name) }}</span>
              </RouterLink>
            </li>
          </ul>
        </li>
      </ul>

      <template v-if="workspaceChannels.length">
        <p
          class="mt-5 mb-1 px-2.5 text-[0.75rem] font-semibold tracking-wide text-muted"
        >
          {{ t("nav.channels") }}
        </p>
        <ul role="list" class="grid gap-0.5">
          <li v-for="channel in workspaceChannels" :key="channel.id">
            <RouterLink
              class="mm-nav-link text-[0.875rem]"
              :to="{
                name: 'channel',
                params: { locale, channelSlug: channel.slug },
                query: keepQuery,
              }"
            >
              <span class="text-muted" aria-hidden="true">#</span
              ><span class="min-w-0 flex-1">{{ L(channel.name) }}</span>
            </RouterLink>
          </li>
        </ul>
      </template>

      <template v-if="auth.isAdmin">
        <p
          class="mt-5 mb-1 px-2.5 text-[0.75rem] font-semibold tracking-wide text-muted"
        >
          {{ t("nav.admin") }}
        </p>
        <ul role="list" class="grid gap-0.5">
          <li v-if="auth.allowsAnywhere('division.manage')">
            <RouterLink
              class="mm-nav-link"
              :to="{ name: 'admin-organization', params: { locale } }"
              >{{ t("nav.adminOrganization") }}</RouterLink
            >
          </li>
          <li v-if="auth.allowsAnywhere('integrations.manage')">
            <RouterLink
              class="mm-nav-link"
              :to="{ name: 'admin-integrations', params: { locale } }"
              >{{ t("nav.adminIntegrations") }}</RouterLink
            >
          </li>
          <li v-if="auth.allowsAnywhere('access.manage')">
            <RouterLink
              class="mm-nav-link"
              :to="{ name: 'admin-access', params: { locale } }"
              >{{ t("nav.adminAccess") }}</RouterLink
            >
          </li>
          <li v-if="auth.allowsAnywhere('access.manage')">
            <RouterLink
              class="mm-nav-link"
              :to="{ name: 'admin-identity', params: { locale } }"
              >{{ t("nav.adminIdentity") }}</RouterLink
            >
          </li>
        </ul>
      </template>
    </nav>

    <main
      id="main"
      class="min-w-0 px-4 py-6 sm:px-8 sm:py-8"
      data-mm="app-main"
    >
      <RouterView />
    </main>
  </div>

  <CommandPalette />
</template>
