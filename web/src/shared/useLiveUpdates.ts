import { onBeforeUnmount, onMounted, ref } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { StreamEventSchema } from "@mastermind/contracts";
import { queryKeysFor } from "./liveEvents";

export type LiveStatus = "connecting" | "live" | "offline";
const EVENT_TYPES = [
  "hello",
  "entity.updated",
  "config.changed",
  "sync.health",
  "message.created",
];

/**
 * Opens the live stream while the app shell is shown. The browser reconnects by itself; while it is down
 * the lists keep refreshing on their own timers, so a dropped stream never means stale data for long.
 */
export function useLiveUpdates() {
  const client = useQueryClient();
  const status = ref<LiveStatus>("connecting");
  let source: EventSource | null = null;

  function connect() {
    if (typeof EventSource === "undefined")
      return void (status.value = "offline");
    source = new EventSource("/api/v1/stream", { withCredentials: true });
    source.onopen = () => {
      status.value = "live";
    };
    source.onerror = () => {
      status.value =
        source?.readyState === EventSource.CLOSED ? "offline" : "connecting";
    };
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (message) => {
        const parsed = StreamEventSchema.safeParse(
          JSON.parse((message as MessageEvent<string>).data),
        );
        if (!parsed.success) return;
        status.value = "live";
        for (const queryKey of queryKeysFor(parsed.data))
          void client.invalidateQueries({ queryKey });
      });
    }
  }

  onMounted(connect);
  onBeforeUnmount(() => source?.close());
  return { status };
}
