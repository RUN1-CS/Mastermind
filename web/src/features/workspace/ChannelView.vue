<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { LOCALES, type Locale } from "@mastermind/contracts";
import EmptyState from "@/components/ui/EmptyState.vue";
import { useLocalized } from "@/shared/useLocalized";
import { useWorkspace } from "./useWorkspace";

const { t, locale } = useI18n();
const L = useLocalized();
const route = useRoute();
const { query, channels, divisions } = useWorkspace();

const channel = computed(() => {
  const slug = String(route.params["channelSlug"]);
  const divisionSlug = route.params["divisionSlug"]
    ? String(route.params["divisionSlug"])
    : null;
  const division = divisionSlug
    ? divisions.value.find((d) => d.slug === divisionSlug)
    : null;
  return channels.value.find(
    (c) => c.slug === slug && c.divisionId === (division?.id ?? null),
  );
});
const division = computed(() =>
  divisions.value.find((d) => d.id === channel.value?.divisionId),
);

// The charter is bilingual; show the reader's language and let them peek at the other.
const other = computed<Locale>(
  () => LOCALES.find((l) => l !== locale.value) ?? "en",
);
const showOther = ref(false);
</script>

<template>
  <p v-if="query.isPending.value" class="text-muted">
    {{ t("shell.loading") }}
  </p>
  <EmptyState v-else-if="!channel" :title="t('channel.notFound')" />
  <article
    v-else
    class="max-w-3xl"
    data-mm="channel"
    :data-kind="channel.kind"
    :style="{ '--mm-division-accent': division?.accent }"
  >
    <header>
      <p class="text-[0.8125rem] text-muted">
        {{ division ? L(division.name) : t("channel.workspaceWide") }}
      </p>
      <h1 class="mt-0.5 text-2xl font-semibold tracking-tight">
        # {{ L(channel.name) }}
      </h1>
      <p class="mt-1 flex gap-2">
        <span v-if="channel.kind === 'system'" class="mm-tag">{{
          t("channel.system")
        }}</span>
        <span v-if="channel.kind === 'announcement'" class="mm-tag">{{
          t("channel.announcement")
        }}</span>
        <span v-if="channel.archived" class="mm-tag">{{
          t("shell.archived")
        }}</span>
      </p>
    </header>

    <section
      class="mt-6 border-l-4 bg-sunken px-5 py-4"
      :style="{ borderColor: division?.accent ?? 'var(--mm-accent)' }"
      :aria-label="t('channel.charter')"
      data-mm="channel-charter"
    >
      <h2 class="text-[0.8125rem] font-semibold tracking-wide text-muted">
        {{ t("channel.charter") }}
      </h2>
      <p class="mt-1.5 max-w-prose" :lang="showOther ? other : locale">
        {{
          showOther ? channel.charter[other] : channel.charter[locale as Locale]
        }}
      </p>
      <button
        type="button"
        class="mt-3 text-[0.8125rem] font-medium text-accent underline underline-offset-4"
        @click="showOther = !showOther"
      >
        {{
          t("channel.viewIn", {
            language: t(`locales.${showOther ? (locale as Locale) : other}`),
          })
        }}
      </button>
    </section>

    <div class="mt-8">
      <EmptyState
        :title="t('channel.conversationsTitle')"
        :body="t('channel.conversationsBody')"
      />
    </div>
  </article>
</template>
