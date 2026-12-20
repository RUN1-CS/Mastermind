<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import EmptyState from "@/components/ui/EmptyState.vue";
import IssueList from "@/features/work/IssueList.vue";
import PullRequestList from "@/features/work/PullRequestList.vue";
import { divisionIcon } from "@/shared/icons";
import { useLocalized } from "@/shared/useLocalized";
import { useWorkspace } from "./useWorkspace";

const TABS = ["dashboard", "prs", "issues", "metrics", "channels"] as const;

const { t, locale } = useI18n();
const L = useLocalized();
const route = useRoute();
const router = useRouter();
const { query, divisionBySlug, channelsOf, slugRedirects } = useWorkspace();

const slug = computed(() => String(route.params["divisionSlug"]));
const tab = computed(() =>
  (TABS as readonly string[]).includes(String(route.params["tab"]))
    ? String(route.params["tab"])
    : "dashboard",
);
const division = computed(() => divisionBySlug(slug.value));

// An old address after a rename: send the person to the current one, keeping the tab and filters.
watchEffect(() => {
  const current = slugRedirects.value[slug.value];
  if (!division.value && current)
    void router.replace({
      name: "division",
      params: { ...route.params, divisionSlug: current },
      query: route.query,
    });
});
</script>

<template>
  <p v-if="query.isPending.value" class="text-muted">
    {{ t("shell.loading") }}
  </p>
  <EmptyState v-else-if="!division" :title="t('hub.notFound')" />
  <article
    v-else
    :style="{ '--mm-division-accent': division.accent }"
    data-mm="division-hub"
    :data-division="division.key"
  >
    <header class="border-t-4 pt-4" :style="{ borderColor: division.accent }">
      <div class="flex items-center gap-3">
        <component
          :is="divisionIcon(division.icon)"
          :size="26"
          :style="{ color: division.accent }"
          aria-hidden="true"
        />
        <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">
          {{ L(division.name) }}
        </h1>
        <span v-if="division.archived" class="mm-tag">{{
          t("shell.archived")
        }}</span>
      </div>
      <p v-if="L(division.description)" class="mt-2 max-w-prose text-muted">
        {{ L(division.description) }}
      </p>
      <nav
        class="mt-5 flex flex-wrap gap-1 border-b border-line"
        :aria-label="t('hub.nav')"
      >
        <RouterLink
          v-for="name in TABS"
          :key="name"
          class="mm-nav-link rounded-b-none"
          :aria-current="tab === name ? 'page' : undefined"
          :to="{
            name: 'division',
            params: { locale, divisionSlug: division.slug, tab: name },
            query: route.query,
          }"
          >{{ t(`hub.tabs.${name}`) }}</RouterLink
        >
      </nav>
    </header>

    <section class="mt-6" :aria-label="t(`hub.tabs.${tab}`)">
      <ul
        v-if="tab === 'channels'"
        role="list"
        class="grid max-w-3xl divide-y divide-line border-y border-line"
      >
        <li
          v-for="channel in channelsOf(division.id)"
          :key="channel.id"
          class="py-3"
        >
          <RouterLink
            class="font-semibold hover:underline"
            :to="{
              name: 'division-channel',
              params: {
                locale,
                divisionSlug: division.slug,
                channelSlug: channel.slug,
              },
              query: route.query,
            }"
            ># {{ L(channel.name) }}</RouterLink
          >
          <span v-if="channel.archived" class="mm-tag ml-2">{{
            t("shell.archived")
          }}</span>
          <p class="mt-1 text-[0.9375rem] text-muted">
            {{ L(channel.charter) }}
          </p>
        </li>
        <li v-if="channelsOf(division.id).length === 0" class="py-3">
          <EmptyState :title="t('hub.channelsEmpty')" />
        </li>
      </ul>
      <PullRequestList v-else-if="tab === 'prs'" :division-id="division.id" />
      <IssueList v-else-if="tab === 'issues'" :division-id="division.id" />
      <EmptyState
        v-else
        :title="t('hub.widgetsTitle')"
        :body="t('hub.widgetsBody')"
      />
    </section>
  </article>
</template>
