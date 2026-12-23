import { StreamEventSchema, type StreamEvent } from "@mastermind/contracts";
import { listen, type Listener } from "../../db/events.ts";
import type { Services } from "../../services.ts";

type Handler = (event: StreamEvent) => void;

/** One database listener per API process, fanned out to every open browser stream in that process. */
export function createEventBus(services: Services) {
  const handlers = new Set<Handler>();
  let listener: Listener | null = null;
  return {
    start() {
      listener = listen(
        services.pool,
        "mm_events",
        (payload) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(payload);
          } catch {
            return;
          }
          const event = StreamEventSchema.safeParse(parsed);
          if (event.success)
            for (const handler of handlers) handler(event.data);
        },
        (error) =>
          services.logger.warn(
            { err: error },
            "live-update listener lost its connection; it will reconnect",
          ),
      );
    },
    subscribe(handler: Handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    get size() {
      return handlers.size;
    },
    async stop() {
      await listener?.close();
      handlers.clear();
    },
  };
}
export type EventBus = ReturnType<typeof createEventBus>;
