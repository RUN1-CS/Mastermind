<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { ArrowDown, ArrowUp } from "lucide-vue-next";
import type { Channel, Division } from "@mastermind/contracts";
import { useWorkspace, WORKSPACE_KEY } from "@/features/workspace/useWorkspace";
import { DIVISION_ICONS } from "@/shared/icons";
import { useLocalized } from "@/shared/useLocalized";
import { useAdminAction } from "./useAdminAction";

const { t } = useI18n();
const L = useLocalized();
const { divisions, channels } = useWorkspace();
const { busy, error, request } = useAdminAction([WORKSPACE_KEY]);

const divisionDialog = ref<HTMLDialogElement | null>(null);
const channelDialog = ref<HTMLDialogElement | null>(null);

const emptyDivision = () => ({
  id: "",
  slug: "",
  nameEn: "",
  nameJa: "",
  descEn: "",
  descJa: "",
  accent: "#3f86f0",
  icon: "folder",
});
const emptyChannel = () => ({
  id: "",
  divisionId: "" as string,
  slug: "",
  nameEn: "",
  nameJa: "",
  charterEn: "",
  charterJa: "",
  kind: "standard" as "standard" | "announcement" | "system",
});
const dform = reactive(emptyDivision());
const cform = reactive(emptyChannel());

function openDivision(division?: Division) {
  Object.assign(
    dform,
    division
      ? {
          id: division.id,
          slug: division.slug,
          nameEn: division.name.en,
          nameJa: division.name.ja,
          descEn: division.description.en,
          descJa: division.description.ja,
          accent: division.accent,
          icon: division.icon,
        }
      : emptyDivision(),
  );
  divisionDialog.value?.showModal();
}
function openChannel(channel?: Channel, divisionId: string | null = null) {
  Object.assign(
    cform,
    channel
      ? {
          id: channel.id,
          divisionId: channel.divisionId ?? "",
          slug: channel.slug,
          nameEn: channel.name.en,
          nameJa: channel.name.ja,
          charterEn: channel.charter.en,
          charterJa: channel.charter.ja,
          kind: channel.kind,
        }
      : { ...emptyChannel(), divisionId: divisionId ?? "" },
  );
  channelDialog.value?.showModal();
}

async function saveDivision() {
  const body = {
    slug: dform.slug,
    name: { en: dform.nameEn, ja: dform.nameJa },
    description: { en: dform.descEn, ja: dform.descJa },
    accent: dform.accent,
    icon: dform.icon,
  };
  const result = dform.id
    ? await request("PATCH", `/admin/divisions/${dform.id}`, body)
    : await request("POST", "/admin/divisions", body);
  if (result) divisionDialog.value?.close();
}
async function saveChannel() {
  const common = {
    slug: cform.slug,
    name: { en: cform.nameEn, ja: cform.nameJa },
    charter: { en: cform.charterEn, ja: cform.charterJa },
  };
  const result = cform.id
    ? await request(
        "PATCH",
        `/admin/channels/${cform.id}`,
        cform.kind === "system" ? common : { ...common, kind: cform.kind },
      )
    : await request("POST", "/admin/channels", {
        ...common,
        divisionId: cform.divisionId || null,
        kind: cform.kind,
      });
  if (result) channelDialog.value?.close();
}

async function move(
  list: { id: string }[],
  index: number,
  delta: number,
  path: string,
) {
  const ids = list.map((item) => item.id);
  const target = index + delta;
  if (target < 0 || target >= ids.length) return;
  [ids[index], ids[target]] = [ids[target]!, ids[index]!];
  await request("POST", path, { ids });
}

const confirmThen = (message: string, run: () => Promise<unknown>) => {
  if (window.confirm(message)) void run();
};
const channelsByDivision = (id: string | null) =>
  channels.value.filter((c) => c.divisionId === id);
const groups = computed(() => [
  ...divisions.value.map((d) => ({
    id: d.id as string | null,
    label: L(d.name),
  })),
  { id: null as string | null, label: t("admin.organization.workspaceWide") },
]);
</script>

<template>
  <div class="max-w-5xl" data-mm="admin-organization">
    <h1 class="text-2xl font-semibold tracking-tight">
      {{ t("admin.organization.title") }}
    </h1>
    <p class="mt-2 max-w-prose text-muted">
      {{ t("admin.organization.lead") }}
    </p>
    <p
      v-if="error"
      class="mt-4 rounded-md bg-danger-soft px-4 py-3 text-danger"
      role="alert"
    >
      {{ error }}
    </p>

    <section class="mt-8" aria-labelledby="divisions-title">
      <div class="flex items-center justify-between gap-3">
        <h2 id="divisions-title" class="text-lg font-semibold">
          {{ t("admin.organization.divisions") }}
        </h2>
        <button
          type="button"
          class="mm-button"
          data-variant="primary"
          @click="openDivision()"
        >
          {{ t("admin.organization.addDivision") }}
        </button>
      </div>
      <div class="mt-3 overflow-x-auto">
        <table class="mm-table">
          <thead>
            <tr>
              <th>{{ t("admin.organization.nameEn") }}</th>
              <th>{{ t("admin.organization.slug") }}</th>
              <th></th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(division, index) in divisions" :key="division.id">
              <td>
                <span
                  class="mr-2 inline-block size-3 rounded-sm align-middle"
                  :style="{ background: division.accent }"
                  aria-hidden="true"
                />{{ L(division.name) }}
              </td>
              <td>
                <code>{{ division.slug }}</code>
              </td>
              <td class="space-x-1">
                <span class="mm-tag">{{
                  division.isDefault
                    ? t("admin.common.default")
                    : t("admin.common.custom")
                }}</span>
                <span v-if="division.modified" class="mm-tag">{{
                  t("admin.common.modified")
                }}</span>
                <span v-if="division.archived" class="mm-tag">{{
                  t("admin.common.archivedBadge")
                }}</span>
              </td>
              <td class="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  class="mm-button"
                  data-size="sm"
                  :disabled="busy || index === 0"
                  :aria-label="t('admin.common.moveUp')"
                  @click="
                    move(divisions, index, -1, '/admin/divisions/reorder')
                  "
                >
                  <ArrowUp :size="14" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="mm-button"
                  data-size="sm"
                  :disabled="busy || index === divisions.length - 1"
                  :aria-label="t('admin.common.moveDown')"
                  @click="move(divisions, index, 1, '/admin/divisions/reorder')"
                >
                  <ArrowDown :size="14" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="mm-button"
                  data-size="sm"
                  @click="openDivision(division)"
                >
                  {{ t("admin.common.edit") }}
                </button>
                <button
                  v-if="division.isDefault && division.modified"
                  type="button"
                  class="mm-button"
                  data-size="sm"
                  :disabled="busy"
                  @click="
                    confirmThen(
                      t('admin.common.confirmReset', {
                        name: L(division.name),
                      }),
                      () =>
                        request(
                          'POST',
                          `/admin/divisions/${division.id}/reset`,
                        ),
                    )
                  "
                >
                  {{ t("admin.common.resetToDefault") }}
                </button>
                <button
                  type="button"
                  class="mm-button"
                  data-size="sm"
                  :disabled="busy"
                  @click="
                    request(
                      'POST',
                      `/admin/divisions/${division.id}/${division.archived ? 'restore' : 'archive'}`,
                    )
                  "
                >
                  {{
                    division.archived
                      ? t("admin.common.restore")
                      : t("admin.common.archive")
                  }}
                </button>
                <button
                  v-if="!division.isDefault && division.archived"
                  type="button"
                  class="mm-button"
                  data-variant="danger"
                  data-size="sm"
                  :disabled="busy"
                  @click="
                    confirmThen(
                      t('admin.common.confirmDelete', {
                        name: L(division.name),
                      }),
                      () =>
                        request('DELETE', `/admin/divisions/${division.id}`),
                    )
                  "
                >
                  {{ t("admin.common.delete") }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="mt-10" aria-labelledby="channels-title">
      <h2 id="channels-title" class="text-lg font-semibold">
        {{ t("admin.organization.channels") }}
      </h2>
      <div v-for="group in groups" :key="group.id ?? 'workspace'" class="mt-5">
        <div class="flex items-center justify-between gap-3">
          <h3 class="font-semibold text-muted">{{ group.label }}</h3>
          <button
            type="button"
            class="mm-button"
            data-size="sm"
            @click="openChannel(undefined, group.id)"
          >
            {{ t("admin.organization.addChannel") }}
          </button>
        </div>
        <div class="mt-2 overflow-x-auto">
          <table class="mm-table">
            <tbody>
              <tr
                v-for="(channel, index) in channelsByDivision(group.id)"
                :key="channel.id"
              >
                <td># {{ L(channel.name) }}</td>
                <td>
                  <code>{{ channel.slug }}</code>
                </td>
                <td class="space-x-1">
                  <span class="mm-tag">{{
                    channel.kind === "system"
                      ? t("admin.organization.kindSystem")
                      : channel.isDefault
                        ? t("admin.common.default")
                        : t("admin.common.custom")
                  }}</span>
                  <span v-if="channel.modified" class="mm-tag">{{
                    t("admin.common.modified")
                  }}</span>
                  <span v-if="channel.archived" class="mm-tag">{{
                    t("admin.common.archivedBadge")
                  }}</span>
                </td>
                <td class="flex flex-wrap justify-end gap-1.5">
                  <button
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    :disabled="busy || index === 0"
                    :aria-label="t('admin.common.moveUp')"
                    @click="
                      move(
                        channelsByDivision(group.id),
                        index,
                        -1,
                        '/admin/channels/reorder',
                      )
                    "
                  >
                    <ArrowUp :size="14" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    :disabled="
                      busy || index === channelsByDivision(group.id).length - 1
                    "
                    :aria-label="t('admin.common.moveDown')"
                    @click="
                      move(
                        channelsByDivision(group.id),
                        index,
                        1,
                        '/admin/channels/reorder',
                      )
                    "
                  >
                    <ArrowDown :size="14" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    @click="openChannel(channel)"
                  >
                    {{ t("admin.common.edit") }}
                  </button>
                  <button
                    v-if="channel.isDefault && channel.modified"
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    :disabled="busy"
                    @click="
                      confirmThen(
                        t('admin.common.confirmReset', {
                          name: L(channel.name),
                        }),
                        () =>
                          request(
                            'POST',
                            `/admin/channels/${channel.id}/reset`,
                          ),
                      )
                    "
                  >
                    {{ t("admin.common.resetToDefault") }}
                  </button>
                  <button
                    v-if="channel.kind !== 'system'"
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    :disabled="busy"
                    @click="
                      request(
                        'POST',
                        `/admin/channels/${channel.id}/${channel.archived ? 'restore' : 'archive'}`,
                      )
                    "
                  >
                    {{
                      channel.archived
                        ? t("admin.common.restore")
                        : t("admin.common.archive")
                    }}
                  </button>
                  <button
                    v-if="
                      channel.kind !== 'system' &&
                      !channel.isDefault &&
                      channel.archived
                    "
                    type="button"
                    class="mm-button"
                    data-variant="danger"
                    data-size="sm"
                    :disabled="busy"
                    @click="
                      confirmThen(
                        t('admin.common.confirmDelete', {
                          name: L(channel.name),
                        }),
                        () =>
                          request('DELETE', `/admin/channels/${channel.id}`),
                      )
                    "
                  >
                    {{ t("admin.common.delete") }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <dialog
      ref="divisionDialog"
      class="mm-dialog"
      :aria-label="
        dform.id
          ? t('admin.organization.editDivision')
          : t('admin.organization.addDivision')
      "
    >
      <form class="grid gap-3" @submit.prevent="saveDivision">
        <h2 class="text-lg font-semibold">
          {{
            dform.id
              ? t("admin.organization.editDivision")
              : t("admin.organization.addDivision")
          }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("admin.organization.nameEn") }}</span
          ><input
            v-model="dform.nameEn"
            class="mm-input"
            required
            maxlength="32"
            lang="en"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.nameJa") }}</span
          ><input
            v-model="dform.nameJa"
            class="mm-input"
            required
            maxlength="32"
            lang="ja"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.slug") }}</span
          ><input
            v-model="dform.slug"
            class="mm-input"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxlength="48"
          /><small>{{ t("admin.organization.slugHelp") }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.organization.descEn") }}</span
          ><textarea
            v-model="dform.descEn"
            class="mm-textarea"
            maxlength="200"
            lang="en"
          />
        </label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.descJa") }}</span
          ><textarea
            v-model="dform.descJa"
            class="mm-textarea"
            maxlength="200"
            lang="ja"
          />
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="mm-field"
            ><span>{{ t("admin.organization.accent") }}</span
            ><input v-model="dform.accent" type="color" class="mm-input p-1"
          /></label>
          <label class="mm-field"
            ><span>{{ t("admin.organization.icon") }}</span
            ><select v-model="dform.icon" class="mm-select">
              <option
                v-for="(_, name) in DIVISION_ICONS"
                :key="name"
                :value="name"
              >
                {{ name }}
              </option>
            </select></label
          >
        </div>
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="mm-button"
            @click="divisionDialog?.close()"
          >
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

    <dialog
      ref="channelDialog"
      class="mm-dialog"
      :aria-label="
        cform.id
          ? t('admin.organization.editChannel')
          : t('admin.organization.addChannel')
      "
    >
      <form class="grid gap-3" @submit.prevent="saveChannel">
        <h2 class="text-lg font-semibold">
          {{
            cform.id
              ? t("admin.organization.editChannel")
              : t("admin.organization.addChannel")
          }}
        </h2>
        <label class="mm-field"
          ><span>{{ t("admin.organization.nameEn") }}</span
          ><input
            v-model="cform.nameEn"
            class="mm-input"
            required
            maxlength="32"
            lang="en"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.nameJa") }}</span
          ><input
            v-model="cform.nameJa"
            class="mm-input"
            required
            maxlength="32"
            lang="ja"
        /></label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.slug") }}</span
          ><input
            v-model="cform.slug"
            class="mm-input"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxlength="48"
          /><small>{{ t("admin.organization.slugHelp") }}</small></label
        >
        <label class="mm-field"
          ><span>{{ t("admin.organization.charterEn") }}</span
          ><textarea
            v-model="cform.charterEn"
            class="mm-textarea"
            required
            maxlength="600"
            lang="en"
          />
        </label>
        <label class="mm-field"
          ><span>{{ t("admin.organization.charterJa") }}</span
          ><textarea
            v-model="cform.charterJa"
            class="mm-textarea"
            required
            maxlength="600"
            lang="ja"
          />
        </label>
        <label v-if="cform.kind !== 'system'" class="mm-field"
          ><span>{{ t("admin.organization.kind") }}</span>
          <select v-model="cform.kind" class="mm-select">
            <option value="standard">
              {{ t("admin.organization.kindStandard") }}
            </option>
            <option value="announcement">
              {{ t("admin.organization.kindAnnouncement") }}
            </option>
          </select>
        </label>
        <p v-else class="text-[0.875rem] text-muted">
          {{ t("admin.organization.systemLocked") }}
        </p>
        <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="mm-button"
            @click="channelDialog?.close()"
          >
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
