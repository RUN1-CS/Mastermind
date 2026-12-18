import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { HealthSchema, ReadinessSchema } from "@mastermind/contracts";
import { apiFetch } from "@/shared/api/client";

const REFRESH_MS = 15_000;

/** Liveness and readiness of the backend, refreshed in the background. */
export function useSystemStatus() {
  const health = useQuery({
    queryKey: ["system", "health"],
    queryFn: ({ signal }) =>
      apiFetch("/health", { schema: HealthSchema, signal }),
    refetchInterval: REFRESH_MS,
    retry: 0,
  });
  const readiness = useQuery({
    queryKey: ["system", "ready"],
    // /ready answers 503 with a normal body when a dependency is down.
    queryFn: ({ signal }) =>
      apiFetch("/ready", {
        schema: ReadinessSchema,
        signal,
        okStatuses: [503],
      }),
    refetchInterval: REFRESH_MS,
    retry: 0,
  });

  const unreachable = computed(() => health.isError.value);
  const updatedAt = computed(() =>
    health.dataUpdatedAt.value ? new Date(health.dataUpdatedAt.value) : null,
  );

  return { health, readiness, unreachable, updatedAt };
}
