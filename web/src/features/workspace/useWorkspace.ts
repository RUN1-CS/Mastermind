import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import {
  WorkspaceSchema,
  type Channel,
  type Division,
} from "@mastermind/contracts";
import { apiFetch } from "@/shared/api/client";
import { useAuthStore } from "@/stores/auth";

export const WORKSPACE_KEY = ["workspace"];

/** Divisions and channels the signed-in person can see. */
export function useWorkspace() {
  const auth = useAuthStore();
  const query = useQuery({
    queryKey: WORKSPACE_KEY,
    queryFn: ({ signal }) =>
      apiFetch("/workspace", { schema: WorkspaceSchema, signal }),
    enabled: computed(() => auth.status === "authenticated"),
    staleTime: 30_000,
  });

  const divisions = computed<Division[]>(
    () => query.data.value?.divisions ?? [],
  );
  const channels = computed<Channel[]>(() => query.data.value?.channels ?? []);
  const slugRedirects = computed(() => query.data.value?.slugRedirects ?? {});
  const workspaceChannels = computed(() =>
    channels.value.filter((c) => c.divisionId === null),
  );
  const channelsOf = (divisionId: string) =>
    channels.value.filter((c) => c.divisionId === divisionId);
  const divisionBySlug = (slug: string) =>
    divisions.value.find((d) => d.slug === slug);

  return {
    query,
    divisions,
    channels,
    slugRedirects,
    workspaceChannels,
    channelsOf,
    divisionBySlug,
  };
}
