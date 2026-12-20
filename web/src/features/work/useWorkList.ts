import { computed, type Ref } from "vue";
import { useInfiniteQuery } from "@tanstack/vue-query";
import type { ZodType } from "zod";
import {
  IssueListSchema,
  PullRequestListSchema,
  type IssueList,
  type PullRequestList,
} from "@mastermind/contracts";
import { apiFetch } from "@/shared/api/client";

interface Filters {
  divisionId: string;
  provider: string | undefined;
  state: string;
  q: string;
}

function useList<T extends { nextCursor: string | null }>(
  kind: "pull-requests" | "issues",
  schema: ZodType<T>,
  filters: Ref<Filters>,
) {
  const query = useInfiniteQuery({
    queryKey: computed(() => [kind, filters.value]),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({
        division: filters.value.divisionId,
        limit: "30",
      });
      if (filters.value.provider)
        params.set("provider", filters.value.provider);
      if (filters.value.state !== "all")
        params.set("state", filters.value.state);
      if (filters.value.q.trim()) params.set("q", filters.value.q.trim());
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch(`/${kind}?${params}`, { schema, signal });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 60_000,
  });
  return query;
}

export const usePullRequests = (filters: Ref<Filters>) =>
  useList<PullRequestList>("pull-requests", PullRequestListSchema, filters);
export const useIssues = (filters: Ref<Filters>) =>
  useList<IssueList>("issues", IssueListSchema, filters);
