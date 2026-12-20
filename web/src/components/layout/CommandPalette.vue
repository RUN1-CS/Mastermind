<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { LOCALES, type Locale } from "@mastermind/contracts";
import { useWorkspace } from "@/features/workspace/useWorkspace";
import { localeSwitchTarget } from "@/app/router";
import { rankCommands, type Command } from "@/shared/commands";
import { useLocalized } from "@/shared/useLocalized";
import { useCommandPalette } from "@/shared/useCommandPalette";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";
import { useRoute } from "vue-router";

const { t, locale } = useI18n();
const L = useLocalized();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const preferences = usePreferencesStore();
const { divisions, channels } = useWorkspace();
const { open, hide } = useCommandPalette();

const dialog = ref<HTMLDialogElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const query = ref("");
const active = ref(0);

const go = (to: Parameters<typeof router.push>[0]) => () =>
  void router.push(to);
const both = (text: { en: string; ja: string }) => [text.en, text.ja];

const commands = computed<Command[]>(() => {
  const params = { locale: locale.value };
  const list: Command[] = [
    {
      id: "overview",
      group: "navigate",
      label: t("nav.overview"),
      keywords: ["overview", "概要"],
      run: go({ name: "overview", params }),
    },
  ];
  for (const d of divisions.value) {
    list.push({
      id: `d-${d.id}`,
      group: "divisions",
      label: L(d.name),
      keywords: [...both(d.name), d.slug],
      run: go({
        name: "division",
        params: { ...params, divisionSlug: d.slug },
      }),
    });
  }
  for (const c of channels.value) {
    const division = divisions.value.find((d) => d.id === c.divisionId);
    list.push({
      id: `c-${c.id}`,
      group: "channels",
      label: `${L(c.name)}${division ? ` · ${L(division.name)}` : ""}`,
      keywords: [...both(c.name), c.slug],
      run: go(
        division
          ? {
              name: "division-channel",
              params: {
                ...params,
                divisionSlug: division.slug,
                channelSlug: c.slug,
              },
            }
          : { name: "channel", params: { ...params, channelSlug: c.slug } },
      ),
    });
  }
  const admin: Array<[string, string, string]> = [
    ["admin-organization", "division.manage", "nav.adminOrganization"],
    ["admin-integrations", "integrations.manage", "nav.adminIntegrations"],
    ["admin-access", "access.manage", "nav.adminAccess"],
    ["admin-identity", "access.manage", "nav.adminIdentity"],
  ];
  for (const [name, permission, label] of admin) {
    if (auth.allowsAnywhere(permission as never))
      list.push({
        id: name,
        group: "admin",
        label: t(label),
        keywords: ["admin", "管理"],
        run: go({ name, params }),
      });
  }
  const other: Locale = LOCALES.find((l) => l !== locale.value) ?? "en";
  list.push(
    {
      id: "theme",
      group: "actions",
      label: t("palette.toggleTheme"),
      keywords: ["theme", "dark", "light", "テーマ"],
      run: () => {
        preferences.theme = preferences.theme === "dark" ? "light" : "dark";
      },
    },
    {
      id: "language",
      group: "actions",
      label: t("palette.switchLanguage", { language: t(`locales.${other}`) }),
      keywords: ["language", "言語"],
      run: () => void router.push(localeSwitchTarget(route, other)),
    },
  );
  return list;
});

const results = computed(() =>
  rankCommands(commands.value, query.value).slice(0, 40),
);
const activeId = computed(() =>
  results.value[active.value]
    ? `cmd-${results.value[active.value]!.id}`
    : undefined,
);
watch(query, () => (active.value = 0));

watch(open, async (isOpen) => {
  if (isOpen) {
    query.value = "";
    active.value = 0;
    dialog.value?.showModal();
    await nextTick();
    input.value?.focus();
  } else if (dialog.value?.open) {
    dialog.value.close();
  }
});

function choose(command: Command | undefined) {
  if (!command) return;
  hide();
  command.run();
}

function onKey(event: KeyboardEvent) {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    active.value = Math.min(active.value + 1, results.value.length - 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    active.value = Math.max(active.value - 1, 0);
  } else if (event.key === "Enter") {
    event.preventDefault();
    choose(results.value[active.value]);
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="mm-palette"
    :aria-label="t('palette.title')"
    data-mm="command-palette"
    @close="hide"
    @click.self="hide"
  >
    <div class="mm-palette-body">
      <input
        ref="input"
        v-model="query"
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        :aria-activedescendant="activeId"
        :placeholder="t('palette.placeholder')"
        class="mm-palette-input"
        autocomplete="off"
        spellcheck="false"
        @keydown="onKey"
      />
      <ul id="palette-list" role="listbox" class="mm-palette-list">
        <li
          v-if="results.length === 0"
          class="px-4 py-6 text-center text-muted"
        >
          {{ t("palette.empty") }}
        </li>
        <li
          v-for="(command, index) in results"
          :id="`cmd-${command.id}`"
          :key="command.id"
          role="option"
          :aria-selected="index === active"
          class="mm-palette-item"
          :data-active="index === active"
          @mousemove="active = index"
          @click="choose(command)"
        >
          <span class="min-w-0 truncate">{{ command.label }}</span>
          <span class="shrink-0 text-[0.75rem] text-muted">{{
            t(`palette.${command.group}`)
          }}</span>
        </li>
      </ul>
    </div>
  </dialog>
</template>
