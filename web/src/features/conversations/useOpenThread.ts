import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { z } from "zod";
import { ThreadDetailSchema } from "@mastermind/contracts";
import { apiFetch } from "@/shared/api/client";

/** "Discuss" on a pull request or issue: finds or creates its one thread, then opens it. */
export function useOpenThread() {
  const router = useRouter();
  const { locale } = useI18n();
  const byId = (threadId: string) =>
    router.push({ name: "thread", params: { locale: locale.value, threadId } });
  const forEntity = async (entityId: string) => {
    const detail = await apiFetch("/threads", {
      method: "POST",
      body: { entityId },
      schema: ThreadDetailSchema,
    });
    await byId(detail.thread.id);
  };
  return Object.assign(forEntity, { byId });
}
export const OkSchema = z.object({ ok: z.boolean() });
