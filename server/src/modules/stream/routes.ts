import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  can,
  canAnywhere,
  type Grant,
  type StreamEvent,
} from "@mastermind/contracts";
import { loadGrants } from "../../db/access.ts";
import { findActiveSession } from "../../db/sessions.ts";
import type { AppEnv, Services } from "../../services.ts";
import { requireAuth } from "../auth/guards.ts";
import type { EventBus } from "./bus.ts";

/** Whether this person may hear about the event. Events carry ids only; the data itself is fetched through the normal, authorized API. */
export function mayReceive(
  grants: readonly Grant[],
  event: StreamEvent,
): boolean {
  switch (event.type) {
    case "hello":
    case "config.changed":
      return true;
    case "entity.updated":
      return event.divisionIds.some((divisionId) =>
        can(grants, "division.view", { divisionId }),
      );
    case "sync.health":
      return canAnywhere(grants, "integrations.manage");
    case "message.created":
      return event.audience.some(
        (a) =>
          a.permission === null ||
          can(grants, a.permission, { divisionId: a.divisionId }),
      );
  }
}

const HEARTBEAT_MS = 25_000;
const REFRESH_MS = 60_000;

export function streamRoutes(services: Services, bus: EventBus) {
  const app = new Hono<AppEnv>();

  app.get("/stream", (c) => {
    const auth = requireAuth(c);
    let grants = auth.grants;
    return streamSSE(c, async (stream) => {
      const send = (event: StreamEvent) =>
        stream
          .writeSSE({ event: event.type, data: JSON.stringify(event) })
          .catch(() => {});
      await send({ type: "hello" });

      const unsubscribe = bus.subscribe((event) => {
        if (mayReceive(grants, event)) void send(event);
      });
      const heartbeat = setInterval(
        () => void stream.write(": keep-alive\n\n").catch(() => {}),
        HEARTBEAT_MS,
      );
      // Permissions and the session are re-checked while the stream is open, so a revoked person stops receiving.
      const refresh = setInterval(async () => {
        try {
          const active = await findActiveSession(services.pool, auth.sessionId);
          if (!active) return void stream.close();
          grants = await loadGrants(services.pool, auth.user.id, auth.groups);
        } catch {
          /* try again next time */
        }
      }, REFRESH_MS);

      await new Promise<void>((resolve) => stream.onAbort(resolve));
      clearInterval(heartbeat);
      clearInterval(refresh);
      unsubscribe();
    });
  });

  return app;
}
