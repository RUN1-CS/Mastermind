<script setup lang="ts">
import { computed, reactive } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import { AccessOverviewSchema, type Assignment } from "@mastermind/contracts";
import { useWorkspace } from "@/features/workspace/useWorkspace";
import { apiFetch } from "@/shared/api/client";
import { useLocalized } from "@/shared/useLocalized";
import { useAdminAction } from "./useAdminAction";

const { t, locale } = useI18n();
const L = useLocalized();
const KEY = ["admin", "access"];
const overview = useQuery({
  queryKey: KEY,
  queryFn: ({ signal }) =>
    apiFetch("/admin/access", { schema: AccessOverviewSchema, signal }),
});
const { divisions } = useWorkspace();
const { busy, error, request } = useAdminAction([KEY, ["workspace"]]);

const form = reactive({
  subjectType: "user" as "user" | "group",
  userId: "",
  group: "",
  roleId: "",
  scope: "org" as "org" | "division",
  divisionId: "",
});
const roles = computed(() => overview.data.value?.roles ?? []);
const users = computed(() => overview.data.value?.users ?? []);
const roleName = (id: string) => {
  const role = roles.value.find((r) => r.id === id);
  return role ? L(role.name) : id;
};
const userLabel = (id: string) =>
  users.value.find((u) => u.id === id)?.email ?? id;
const scopeLabel = (a: Assignment) =>
  a.scope.type === "org"
    ? t("admin.access.scopeOrg")
    : L(
        divisions.value.find((d) => d.id === a.scope.id)?.name ?? {
          en: String(a.scope.id),
          ja: String(a.scope.id),
        },
      );
const assignmentsOf = (userId: string) =>
  (overview.data.value?.assignments ?? []).filter(
    (a) => a.subjectType === "user" && a.subjectId === userId,
  );
const groupAssignments = computed(() =>
  (overview.data.value?.assignments ?? []).filter(
    (a) => a.subjectType === "group",
  ),
);
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(locale.value === "ja" ? "ja-JP" : "en")
    : t("admin.access.neverSignedIn");

async function add() {
  const subjectId =
    form.subjectType === "user" ? form.userId : form.group.trim();
  const scope =
    form.scope === "org"
      ? { type: "org" as const, id: null }
      : { type: "division" as const, id: form.divisionId };
  const created = await request("POST", "/admin/assignments", {
    subjectType: form.subjectType,
    subjectId,
    roleId: form.roleId,
    scope,
  });
  if (created) {
    form.group = "";
    form.userId = "";
  }
}
</script>

<template>
  <div class="max-w-5xl" data-mm="admin-access">
    <h1 class="text-2xl font-semibold tracking-tight">
      {{ t("admin.access.title") }}
    </h1>
    <p class="mt-2 max-w-prose text-muted">{{ t("admin.access.lead") }}</p>
    <p
      v-if="error"
      class="mt-4 rounded-md bg-danger-soft px-4 py-3 text-danger"
      role="alert"
    >
      {{ error }}
    </p>
    <p v-if="overview.isPending.value" class="mt-6 text-muted">
      {{ t("shell.loading") }}
    </p>

    <template v-else-if="overview.data.value">
      <section class="mt-8" aria-labelledby="people-title">
        <h2 id="people-title" class="text-lg font-semibold">
          {{ t("admin.access.people") }}
        </h2>
        <div class="mt-3 overflow-x-auto">
          <table class="mm-table">
            <tbody>
              <tr v-for="user in users" :key="user.id">
                <td>
                  <span class="font-medium">{{ user.displayName }}</span
                  ><br /><span class="text-muted">{{ user.email }}</span>
                </td>
                <td class="space-y-1">
                  <div
                    v-for="a in assignmentsOf(user.id)"
                    :key="a.id"
                    class="flex items-center gap-2"
                  >
                    <span class="mm-tag"
                      >{{ roleName(a.roleId) }} · {{ scopeLabel(a) }}</span
                    >
                    <button
                      type="button"
                      class="text-[0.8125rem] text-danger underline underline-offset-2"
                      :disabled="busy"
                      @click="request('DELETE', `/admin/assignments/${a.id}`)"
                    >
                      {{ t("admin.access.remove") }}
                    </button>
                  </div>
                </td>
                <td class="text-muted">
                  {{ t("admin.access.lastSignIn") }}:
                  {{ when(user.lastLoginAt) }}
                </td>
                <td class="text-right">
                  <span v-if="user.disabled" class="mm-tag mr-2">{{
                    t("admin.access.disabled")
                  }}</span>
                  <button
                    type="button"
                    class="mm-button"
                    data-size="sm"
                    :disabled="busy"
                    @click="
                      request('PATCH', `/admin/users/${user.id}`, {
                        disabled: !user.disabled,
                      })
                    "
                  >
                    {{
                      user.disabled
                        ? t("admin.access.enable")
                        : t("admin.access.disable")
                    }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="mt-10" aria-labelledby="groups-title">
        <h2 id="groups-title" class="text-lg font-semibold">
          {{ t("admin.access.subjectGroup") }}
        </h2>
        <ul role="list" class="mt-2 grid max-w-xl gap-1.5">
          <li
            v-for="a in groupAssignments"
            :key="a.id"
            class="flex items-center gap-2"
          >
            <code>{{ a.subjectId }}</code
            ><span class="mm-tag"
              >{{ roleName(a.roleId) }} · {{ scopeLabel(a) }}</span
            >
            <button
              type="button"
              class="text-[0.8125rem] text-danger underline underline-offset-2"
              :disabled="busy"
              @click="request('DELETE', `/admin/assignments/${a.id}`)"
            >
              {{ t("admin.access.remove") }}
            </button>
          </li>
        </ul>
      </section>

      <section class="mt-10" aria-labelledby="add-title">
        <h2 id="add-title" class="text-lg font-semibold">
          {{ t("admin.access.addAssignment") }}
        </h2>
        <form
          class="mt-3 grid max-w-2xl gap-3 sm:grid-cols-2"
          @submit.prevent="add"
        >
          <label class="mm-field"
            ><span>{{ t("admin.access.subject") }}</span>
            <select v-model="form.subjectType" class="mm-select">
              <option value="user">{{ t("admin.access.subjectUser") }}</option>
              <option value="group">
                {{ t("admin.access.subjectGroup") }}
              </option>
            </select></label
          >
          <label v-if="form.subjectType === 'user'" class="mm-field"
            ><span>{{ t("admin.access.subjectUser") }}</span>
            <select v-model="form.userId" class="mm-select" required>
              <option value="" disabled></option>
              <option v-for="u in users" :key="u.id" :value="u.id">
                {{ u.email }}
              </option>
            </select></label
          >
          <label v-else class="mm-field"
            ><span>{{ t("admin.access.groupName") }}</span
            ><input v-model="form.group" class="mm-input" required
          /></label>
          <label class="mm-field"
            ><span>{{ t("admin.access.role") }}</span>
            <select v-model="form.roleId" class="mm-select" required>
              <option value="" disabled></option>
              <option v-for="r in roles" :key="r.id" :value="r.id">
                {{ L(r.name) }}
              </option>
            </select></label
          >
          <label class="mm-field"
            ><span>{{ t("admin.access.scope") }}</span>
            <select v-model="form.scope" class="mm-select">
              <option value="org">{{ t("admin.access.scopeOrg") }}</option>
              <option value="division">
                {{ t("admin.access.scopeDivision") }}
              </option>
            </select></label
          >
          <label v-if="form.scope === 'division'" class="mm-field"
            ><span>{{ t("admin.organization.division") }}</span>
            <select v-model="form.divisionId" class="mm-select" required>
              <option value="" disabled></option>
              <option v-for="d in divisions" :key="d.id" :value="d.id">
                {{ L(d.name) }}
              </option>
            </select></label
          >
          <div class="sm:col-span-2">
            <button
              type="submit"
              class="mm-button"
              data-variant="primary"
              :disabled="busy"
            >
              {{ t("admin.common.add") }}
            </button>
          </div>
        </form>
      </section>
    </template>
  </div>
</template>
