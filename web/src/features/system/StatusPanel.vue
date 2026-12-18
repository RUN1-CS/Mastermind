<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  CircleHelp,
} from "lucide-vue-next";
import { useSystemStatus } from "./useSystemStatus";

const { t, d } = useI18n();
const { health, readiness, unreachable, updatedAt } = useSystemStatus();

type State = "ok" | "down" | "pending" | "unknown";

const rows = computed(() => {
  const waiting = health.isPending.value;
  const ready = readiness.data.value;
  const make = (key: string, state: State, text: string) => ({
    key,
    state,
    text,
  });
  if (unreachable.value) {
    return [
      make("api", "down", t("status.down")),
      make("database", "unknown", "–"),
      make("migrations", "unknown", "–"),
    ];
  }
  if (waiting || !ready) {
    return [
      make(
        "api",
        waiting ? "pending" : "ok",
        waiting ? t("status.pending") : t("status.ok"),
      ),
      make("database", "pending", t("status.pending")),
      make("migrations", "pending", t("status.pending")),
    ];
  }
  return [
    make("api", "ok", t("status.ok")),
    make(
      "database",
      ready.checks.database ? "ok" : "down",
      ready.checks.database ? t("status.ok") : t("status.down"),
    ),
    make(
      "migrations",
      ready.checks.migrations
        ? "ok"
        : ready.checks.database
          ? "pending"
          : "unknown",
      ready.checks.migrations
        ? t("status.migrationsCurrent")
        : t("status.migrationsPending"),
    ),
  ];
});

const icons = {
  ok: CircleCheck,
  down: CircleAlert,
  pending: LoaderCircle,
  unknown: CircleHelp,
};
</script>

<template>
  <section aria-labelledby="status-title" data-mm="status-panel">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="status-title" class="text-base font-semibold">
        {{ t("status.title") }}
      </h2>
      <p class="text-[0.8125rem] text-muted" aria-live="polite">
        <template v-if="health.data.value">{{
          t("status.version", { version: health.data.value.version })
        }}</template>
        <template v-if="health.data.value && updatedAt"> · </template>
        <template v-if="updatedAt">{{
          t("status.updated", { time: d(updatedAt, "short") })
        }}</template>
      </p>
    </div>

    <ul class="mt-3 divide-y divide-line border-y border-line" role="list">
      <li
        v-for="row in rows"
        :key="row.key"
        class="flex items-center justify-between gap-4 px-1"
        :style="{ minHeight: 'var(--mm-row-height)' }"
      >
        <span>{{ t(`status.${row.key}`) }}</span>
        <span class="mm-chip" :data-state="row.state">
          <component
            :is="icons[row.state]"
            :size="15"
            aria-hidden="true"
            :class="row.state === 'pending' ? 'animate-spin' : ''"
          />
          {{ row.text }}
        </span>
      </li>
    </ul>

    <div
      v-if="unreachable"
      class="mt-4 rounded-md border border-line-strong bg-danger-soft px-4 py-3 text-danger"
      role="alert"
    >
      <p class="font-semibold">{{ t("status.unreachableTitle") }}</p>
      <p class="mt-1 text-[0.875rem]">{{ t("status.unreachableHelp") }}</p>
    </div>
  </section>
</template>
