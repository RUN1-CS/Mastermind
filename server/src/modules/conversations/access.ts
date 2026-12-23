import {
  can,
  type ActionState,
  type Channel,
  type Grant,
  type Thread,
} from "@mastermind/contracts";
import {
  getEntityContext,
  getConnection,
  type ConnectionRow,
  type EntityContext,
} from "../../db/integrations.ts";
import { listChannels } from "../../db/organization.ts";
import type { Db } from "../../db/pool.ts";

/** Mirrors what navigation shows: a channel is visible when its division is, plus any extra permission it needs. */
export function canViewChannel(
  grants: readonly Grant[],
  channel: Channel,
): boolean {
  if (
    channel.divisionId &&
    !can(grants, "division.view", { divisionId: channel.divisionId })
  )
    return false;
  if (channel.viewPermission)
    return can(grants, channel.viewPermission, {
      divisionId: channel.divisionId,
      channelId: channel.id,
    });
  return true;
}

export function canPostChannel(
  grants: readonly Grant[],
  channel: Channel,
): boolean {
  if (channel.archived || !canViewChannel(grants, channel)) return false;
  if (
    !can(grants, "channel.post", {
      divisionId: channel.divisionId,
      channelId: channel.id,
    })
  )
    return false;
  return (
    channel.kind !== "announcement" ||
    can(grants, "announcement.publish", {
      divisionId: channel.divisionId,
      channelId: channel.id,
    })
  );
}

export const entityDivisionIds = (repo: EntityContext["repo"]) =>
  [repo.primaryDivisionId, ...repo.watcherDivisionIds].filter(
    (d): d is string => !!d,
  );
export const canViewEntity = (grants: readonly Grant[], ctx: EntityContext) =>
  entityDivisionIds(ctx.repo).some((divisionId) =>
    can(grants, "division.view", { divisionId }),
  );
const anyDivision = (
  grants: readonly Grant[],
  permission: Parameters<typeof can>[1],
  divisionIds: string[],
) => divisionIds.some((divisionId) => can(grants, permission, { divisionId }));

export interface ThreadAccess {
  entity: EntityContext | null;
  entityVisible: boolean;
  channels: Channel[];
  view: boolean;
  post: boolean;
  divisionIds: string[];
  connection: ConnectionRow | null;
}

/**
 * A thread is visible to anyone who can see the item it is about, and to anyone who can see a channel it was
 * shared into: sharing is an explicit decision to bring that audience in, without copying the conversation.
 */
export async function threadAccess(
  db: Db,
  grants: readonly Grant[],
  thread: Thread,
): Promise<ThreadAccess> {
  const entity = thread.entityId
    ? await getEntityContext(db, thread.entityId)
    : null;
  const entityVisible = entity ? canViewEntity(grants, entity) : false;
  const channels = (await listChannels(db)).filter((c) =>
    thread.channelIds.includes(c.id),
  );
  const divisionIds = [
    ...(entity ? entityDivisionIds(entity.repo) : []),
    ...channels.map((c) => c.divisionId).filter((d): d is string => !!d),
  ];
  const view = entityVisible || channels.some((c) => canViewChannel(grants, c));
  const post =
    (entityVisible &&
      entity !== null &&
      anyDivision(grants, "channel.post", entityDivisionIds(entity.repo))) ||
    channels.some((c) => canPostChannel(grants, c));
  return {
    entity,
    entityVisible,
    channels,
    view,
    post,
    divisionIds,
    connection: entity
      ? await getConnection(db, entity.repo.connectionId)
      : null,
  };
}

export function actionStates(grants: readonly Grant[], access: ThreadAccess) {
  const { entity, connection } = access;
  const write = (
    permission: Parameters<typeof can>[1],
    capability: "supportsReviewRequestsApi" | null,
    applies: boolean,
  ): ActionState => {
    if (!entity || !applies) return "not_applicable";
    if (!anyDivision(grants, permission, entityDivisionIds(entity.repo)))
      return "no_permission";
    if (capability && !connection?.capabilities?.[capability])
      return "unsupported";
    return connection?.write_token_enc ? "ok" : "no_write_token";
  };
  return {
    requestReview: write(
      "review.request",
      "supportsReviewRequestsApi",
      entity?.entityKind === "pull_request",
    ),
    assign: write("issue.triage", null, entity !== null),
    escalate: (anyDivision(grants, "alert.escalate", access.divisionIds)
      ? "ok"
      : "no_permission") as ActionState,
  };
}
