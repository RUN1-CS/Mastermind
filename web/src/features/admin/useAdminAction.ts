import { ref } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { z } from "zod";
import { apiFetch, ApiRequestError } from "@/shared/api/client";

/** Runs an admin change, shows the server's reason if it is refused, and refreshes what depends on it. */
export function useAdminAction(invalidate: readonly (readonly string[])[]) {
  const client = useQueryClient();
  const busy = ref(false);
  const error = ref<string | null>(null);

  async function request<T = unknown>(
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    schema?: z.ZodType<T>,
  ): Promise<T | null> {
    busy.value = true;
    error.value = null;
    try {
      const result = await apiFetch(path, {
        method,
        body: body ?? {},
        schema: (schema ?? z.unknown()) as z.ZodType<T>,
      });
      await Promise.all(
        invalidate.map((key) =>
          client.invalidateQueries({ queryKey: [...key] }),
        ),
      );
      return result;
    } catch (cause) {
      error.value =
        cause instanceof ApiRequestError ? cause.message : String(cause);
      return null;
    } finally {
      busy.value = false;
    }
  }
  return { busy, error, request };
}
