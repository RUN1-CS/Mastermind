import pg from "pg";
import type { Db } from "./pool.ts";

const CHANNELS = new Set(["mm_events", "mm_sync"]);

/** Fan-out between processes: the worker publishes, every API process listens and forwards to browsers. */
export async function publishEvent(db: Db, event: unknown): Promise<void> {
  await db.query("select pg_notify('mm_events', $1)", [JSON.stringify(event)]);
}

/** Wakes a worker so a webhook is acted on in seconds instead of at the next timer tick. */
export async function notifySync(db: Db): Promise<void> {
  await db.query("select pg_notify('mm_sync', '')");
}

export interface Listener {
  close: () => Promise<void>;
}

/**
 * LISTEN on a dedicated connection, reconnecting with a delay if it drops. Events sent while it was down
 * are lost, which is why every consumer treats them as hints and the data is always re-read from tables.
 */
export function listen(
  pool: pg.Pool,
  channel: string,
  onMessage: (payload: string) => void,
  onProblem?: (error: unknown) => void,
): Listener {
  if (!CHANNELS.has(channel)) throw new Error(`Unknown channel ${channel}`);
  let client: pg.PoolClient | null = null;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const connect = async () => {
    if (closed) return;
    try {
      const next = await pool.connect();
      client = next;
      next.on("notification", (message) => {
        if (message.channel === channel) onMessage(message.payload ?? "");
      });
      const lost = (error?: unknown) => {
        if (client !== next) return;
        client = null;
        next.removeAllListeners();
        next.release(true);
        onProblem?.(error ?? new Error("listener connection ended"));
        if (!closed) retry = setTimeout(() => void connect(), 3000);
      };
      next.on("error", lost);
      next.on("end", () => lost());
      await next.query(`listen ${channel}`);
    } catch (error) {
      onProblem?.(error);
      if (!closed) retry = setTimeout(() => void connect(), 3000);
    }
  };
  void connect();

  return {
    close: async () => {
      closed = true;
      clearTimeout(retry);
      const current = client;
      client = null;
      if (current) {
        current.removeAllListeners();
        current.release(true);
      }
    },
  };
}
