import type { StreamEvent } from "@mastermind/contracts";

/** Which cached queries a live event makes stale. The events carry no data: screens simply re-read through the normal API. */
export function queryKeysFor(event: StreamEvent): string[][] {
  switch (event.type) {
    case "entity.updated":
      return [
        ["pull-requests"],
        ["issues"],
        ["admin", "repositories"],
        ["admin", "connections"],
      ];
    case "config.changed":
      return [["workspace"], ["admin"]];
    case "sync.health":
      return [
        ["admin", "connections"],
        ["admin", "repositories"],
      ];
    case "message.created":
      return [["thread"], ["channel-feed"], ["pull-requests"], ["issues"]];
    case "hello":
      return [];
  }
}
