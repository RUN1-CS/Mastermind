import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { z } from "zod";
import {
  MeSchema,
  can,
  canAnywhere,
  type AccessTarget,
  type Me,
  type Permission,
} from "@mastermind/contracts";
import { apiFetch, ApiRequestError } from "@/shared/api/client";

const ADMIN_PERMISSIONS: Permission[] = [
  "division.manage",
  "channel.manage",
  "access.manage",
  "integrations.manage",
  "rules.manage",
  "audit.view",
  "theme.manage",
];

/** Who is signed in and what they may do. The server is the authority; this only decides what to show. */
export const useAuthStore = defineStore("auth", () => {
  const status = ref<"unknown" | "authenticated" | "anonymous">("unknown");
  const me = ref<Me | null>(null);
  let loading: Promise<void> | null = null;

  async function load(): Promise<void> {
    try {
      me.value = await apiFetch("/me", { schema: MeSchema });
      status.value = "authenticated";
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.code === "unauthenticated"
      ) {
        me.value = null;
        status.value = "anonymous";
      } else {
        throw error;
      }
    }
  }

  function ensureLoaded(): Promise<void> {
    if (status.value !== "unknown") return Promise.resolve();
    loading ??= load().finally(() => {
      loading = null;
    });
    return loading;
  }

  async function signOut(): Promise<void> {
    await apiFetch("/auth/logout", {
      method: "POST",
      body: {},
      schema: z.object({ ok: z.boolean() }),
    });
    me.value = null;
    status.value = "anonymous";
  }

  const grants = computed(() => me.value?.grants ?? []);
  const allows = (permission: Permission, target?: AccessTarget) =>
    can(grants.value, permission, target);
  const allowsAnywhere = (permission: Permission) =>
    canAnywhere(grants.value, permission);
  const isAdmin = computed(() =>
    ADMIN_PERMISSIONS.some((permission) =>
      canAnywhere(grants.value, permission),
    ),
  );

  return {
    status,
    me,
    load,
    ensureLoaded,
    signOut,
    allows,
    allowsAnywhere,
    isAdmin,
  };
});
