import { Hono } from "hono";
import {
  ActionBodySchema,
  CreateThreadSchema,
  EscalateSchema,
  MarkMessageSchema,
  PostMessageSchema,
  ShareThreadSchema,
  can,
  type Feed,
  type FeedItem,
  type ThreadDetail,
} from "@mastermind/contracts";
import * as conv from "../../db/conversations.ts";
import { notifySync } from "../../db/events.ts";
import { getEntityContext, requestResync } from "../../db/integrations.ts";
import { getChannel } from "../../db/organization.ts";
import { getUser, searchPeople } from "../../db/users.ts";
import { AppError } from "../../errors.ts";
import type {
  AppContext,
  AppEnv,
  AuthContext,
  Services,
} from "../../services.ts";
import { requireAuth } from "../auth/guards.ts";
import { performItemAction } from "../integrations/actions.ts";
import { readJson } from "../organization/routes.ts";
import {
  actionStates,
  canPostChannel,
  canViewChannel,
  canViewEntity,
  threadAccess,
} from "./access.ts";

const notFound = (what: string) =>
  new AppError("not_found", `${what} not found`);

export function conversationRoutes(services: Services) {
  const app = new Hono<AppEnv>();
  const pool = services.pool;

  async function loadThread(auth: AuthContext, id: string) {
    const thread = await conv.getThread(pool, id);
    if (!thread) throw notFound("Thread");
    const access = await threadAccess(pool, auth.grants, thread);
    if (!access.view) throw notFound("Thread"); // do not reveal that it exists
    return { thread, access };
  }

  async function detail(auth: AuthContext, id: string): Promise<ThreadDetail> {
    const { thread, access } = await loadThread(auth, id);
    return {
      thread,
      messages: await conv.threadMessages(pool, thread.id),
      canPost: access.post,
      actions: actionStates(auth.grants, access),
      entity:
        access.entity && access.entityVisible
          ? ({
              ...access.entity.item,
              entityKind: access.entity.entityKind,
            } as ThreadDetail["entity"])
          : null,
    };
  }

  const announceThread = async (threadId: string) =>
    services.publish({
      type: "message.created",
      threadId,
      channelId: null,
      audience: await conv.threadAudience(pool, threadId),
    });

  app.get("/people", async (c) => {
    requireAuth(c);
    return c.json({
      people: await searchPeople(
        pool,
        (c.req.query("q") ?? "").trim().slice(0, 60),
        30,
      ),
    });
  });

  // ---- channels ----
  app.get("/channels/:id/feed", async (c) => {
    const auth = requireAuth(c);
    const channel = await getChannel(pool, c.req.param("id"));
    if (!channel || !canViewChannel(auth.grants, channel))
      throw notFound("Channel");
    const limit = Math.min(Number(c.req.query("limit") ?? 30) || 30, 100);
    const page = await conv.channelFeed(
      pool,
      channel.id,
      c.req.query("before") ?? null,
      limit,
    );
    const items: FeedItem[] = [];
    for (const item of page.items) {
      if (item.message)
        items.push({ type: "message", at: item.at, message: item.message });
      else if (item.thread) {
        const entity = item.thread.entityId
          ? await getEntityContext(pool, item.thread.entityId)
          : null;
        items.push({
          type: "thread",
          at: item.at,
          thread: item.thread,
          entity:
            entity && canViewEntity(auth.grants, entity)
              ? ({ ...entity.item, entityKind: entity.entityKind } as never)
              : null,
        });
      }
    }
    const body: Feed = {
      items,
      nextBefore: page.nextBefore,
      canPost: canPostChannel(auth.grants, channel),
    };
    return c.json(body);
  });

  app.post("/channels/:id/messages", async (c) => {
    const auth = requireAuth(c);
    const channel = await getChannel(pool, c.req.param("id"));
    if (!channel || !canViewChannel(auth.grants, channel))
      throw notFound("Channel");
    if (!canPostChannel(auth.grants, channel))
      throw new AppError("forbidden", "You cannot post in this channel", {
        permission:
          channel.kind === "announcement"
            ? "announcement.publish"
            : "channel.post",
      });
    const { body } = await readJson(c, PostMessageSchema);
    const message = await conv.createMessage(pool, {
      channelId: channel.id,
      authorId: auth.user.id,
      body,
    });
    await services.publish({
      type: "message.created",
      threadId: null,
      channelId: channel.id,
      audience: [
        conv.channelAudience({
          division_id: channel.divisionId,
          view_permission: channel.viewPermission,
        }),
      ],
    });
    return c.json(message, 201);
  });

  // ---- threads ----
  app.post("/threads", async (c) => {
    const auth = requireAuth(c);
    const input = await readJson(c, CreateThreadSchema);
    if ("entityId" in input) {
      const ctx = await getEntityContext(pool, input.entityId);
      if (!ctx || !canViewEntity(auth.grants, ctx)) throw notFound("Item");
      const thread = await conv.ensureEntityThread(
        pool,
        {
          entityId: ctx.item.id,
          entityKind: ctx.entityKind,
          repoId: ctx.repo.id,
          title: ctx.item.title,
        },
        auth.user.id,
      );
      return c.json(await detail(auth, thread.id), 201);
    }
    const channel = await getChannel(pool, input.channelId);
    if (!channel || !canViewChannel(auth.grants, channel))
      throw notFound("Channel");
    if (!canPostChannel(auth.grants, channel))
      throw new AppError("forbidden", "You cannot post in this channel", {
        permission: "channel.post",
      });
    const thread = await conv.createTopicThread(
      pool,
      input.title,
      channel.id,
      auth.user.id,
    );
    await conv.createMessage(pool, {
      threadId: thread.id,
      authorId: auth.user.id,
      body: input.body,
    });
    await announceThread(thread.id);
    return c.json(await detail(auth, thread.id), 201);
  });

  app.get("/threads/:id", async (c) =>
    c.json(await detail(requireAuth(c), c.req.param("id"))),
  );

  app.post("/threads/:id/messages", async (c) => {
    const auth = requireAuth(c);
    const { thread, access } = await loadThread(auth, c.req.param("id"));
    if (!access.post)
      throw new AppError("forbidden", "You cannot reply in this thread", {
        permission: "channel.post",
      });
    const { body } = await readJson(c, PostMessageSchema);
    const message = await conv.createMessage(pool, {
      threadId: thread.id,
      authorId: auth.user.id,
      body,
    });
    await announceThread(thread.id);
    return c.json(message, 201);
  });

  app.post("/threads/:id/share", async (c) => {
    const auth = requireAuth(c);
    const { thread } = await loadThread(auth, c.req.param("id"));
    const { channelId } = await readJson(c, ShareThreadSchema);
    const channel = await getChannel(pool, channelId);
    if (!channel || !canViewChannel(auth.grants, channel))
      throw notFound("Channel");
    if (!canPostChannel(auth.grants, channel))
      throw new AppError("forbidden", "You cannot post in that channel", {
        permission: "channel.post",
      });
    if (!(await conv.shareThread(pool, thread.id, channel.id, auth.user.id)))
      throw new AppError("conflict", "This thread is already in that channel");
    await conv.createMessage(pool, {
      threadId: thread.id,
      authorId: null,
      kind: "system",
      system: {
        event: "shared",
        params: { channel: channel.slug, by: auth.user.displayName },
      },
    });
    await services.audit(c, {
      action: "thread.share",
      targetType: "thread",
      targetId: thread.id,
      after: { channel: channel.id },
    });
    await announceThread(thread.id);
    return c.json(await detail(auth, thread.id));
  });

  app.post("/threads/:id/escalate", async (c) => {
    const auth = requireAuth(c);
    const { thread, access } = await loadThread(auth, c.req.param("id"));
    if (actionStates(auth.grants, access).escalate !== "ok")
      throw new AppError("forbidden", "You cannot escalate this", {
        permission: "alert.escalate",
      });
    const input = await readJson(c, EscalateSchema);
    const owner = await getUser(pool, input.ownerUserId);
    if (!owner || owner.disabled)
      throw new AppError(
        "validation_failed",
        "The owner must be an active person",
      );
    await conv.recordEscalation(pool, {
      threadId: thread.id,
      reason: input.reason,
      ownerId: owner.id,
      ownerLabel: owner.display_name,
      nextAction: input.nextAction,
      createdBy: auth.user.id,
    });
    await conv.createMessage(pool, {
      threadId: thread.id,
      authorId: auth.user.id,
      body: `${input.reason}\n\n**${input.nextAction}**`,
      system: null,
    });
    await conv.createMessage(pool, {
      threadId: thread.id,
      authorId: null,
      kind: "system",
      system: {
        event: "escalated",
        params: { owner: owner.display_name, by: auth.user.displayName },
      },
    });
    await services.audit(c, {
      action: "thread.escalate",
      targetType: "thread",
      targetId: thread.id,
      after: {
        owner: owner.id,
        reason: input.reason,
        nextAction: input.nextAction,
      },
    });
    await announceThread(thread.id);
    return c.json({ ok: true });
  });

  // ---- messages ----
  app.post("/messages/:id/mark", async (c) => {
    const auth = requireAuth(c);
    const row = await conv.getMessageRow(pool, c.req.param("id"));
    if (!row?.thread_id) throw notFound("Message");
    const { thread, access } = await loadThread(auth, row.thread_id);
    if (!access.post)
      throw new AppError(
        "forbidden",
        "You cannot mark replies in this thread",
        { permission: "channel.post" },
      );
    if (row.kind === "system")
      throw new AppError(
        "conflict",
        "Only replies written by people can be marked",
      );
    const { mark } = await readJson(c, MarkMessageSchema);
    const message = await conv.getMessage(pool, row.id);
    if (
      !(await conv.markMessage(
        pool,
        row.id,
        mark,
        auth.user.id,
        message?.body ?? "",
      ))
    )
      throw new AppError(
        "conflict",
        "This reply is already marked, or was removed",
      );
    await services.audit(c, {
      action: `thread.${mark}`,
      targetType: "message",
      targetId: row.id,
      after: { thread: thread.id },
    });
    await announceThread(thread.id);
    return c.json(await conv.getMessage(pool, row.id));
  });

  app.delete("/messages/:id", async (c) => {
    const auth = requireAuth(c);
    const row = await conv.getMessageRow(pool, c.req.param("id"));
    if (!row || row.deleted_at) throw notFound("Message");
    if (row.mark)
      throw new AppError(
        "conflict",
        "A marked reply is part of the record and cannot be removed",
      );
    let allowed = row.author_id === auth.user.id;
    if (row.channel_id) {
      const channel = await getChannel(pool, row.channel_id);
      if (!channel || !canViewChannel(auth.grants, channel))
        throw notFound("Message");
      allowed ||= can(auth.grants, "channel.manage", {
        divisionId: channel.divisionId,
        channelId: channel.id,
      });
    } else if (row.thread_id) {
      const { access } = await loadThread(auth, row.thread_id);
      allowed &&= access.view;
      allowed ||= can(auth.grants, "channel.manage");
    }
    if (!allowed)
      throw new AppError("forbidden", "You can only remove your own messages", {
        permission: "channel.manage",
      });
    await conv.softDeleteMessage(pool, row.id);
    await services.audit(c, {
      action: "message.delete",
      targetType: "message",
      targetId: row.id,
    });
    if (row.thread_id) await announceThread(row.thread_id);
    return c.json({ ok: true });
  });

  // ---- actions on pull requests and issues, performed with the connection's write token ----
  async function runAction(c: AppContext, kind: "request-review" | "assign") {
    const auth = requireAuth(c);
    const ctx = await getEntityContext(pool, c.req.param("id") ?? "");
    if (!ctx || !canViewEntity(auth.grants, ctx)) throw notFound("Item");
    const { login } = await readJson(c, ActionBodySchema);
    const thread = ctx.item.thread
      ? await conv.getThread(pool, ctx.item.thread.id)
      : null;
    const access = await threadAccess(
      pool,
      auth.grants,
      thread ?? {
        id: "",
        kind: "entity",
        title: "",
        entityId: ctx.item.id,
        entityKind: ctx.entityKind,
        channelIds: [],
        messageCount: 0,
        decisionCount: 0,
        resolved: false,
        lastActivityAt: "",
        createdAt: "",
      },
    );
    const state = actionStates(auth.grants, access)[
      kind === "request-review" ? "requestReview" : "assign"
    ];
    if (state === "no_permission")
      throw new AppError(
        "forbidden",
        "You do not have permission for this action",
        {
          permission:
            kind === "request-review" ? "review.request" : "issue.triage",
        },
      );
    if (state === "not_applicable")
      throw new AppError("conflict", "This action does not apply to this item");
    if (state === "unsupported")
      throw new AppError(
        "capability_unavailable",
        "This server does not support review requests through its API",
      );
    if (state === "no_write_token" || !access.connection?.write_token_enc)
      throw new AppError(
        "capability_unavailable",
        "This connection has no write token. An administrator can add one under Git connections.",
      );

    await performItemAction(
      services,
      access.connection,
      {
        kind: ctx.repo.kind,
        owner: ctx.repo.owner,
        name: ctx.repo.name,
        number: ctx.number,
      },
      kind,
      login,
    );
    await services.audit(c, {
      action: kind === "request-review" ? "item.request_review" : "item.assign",
      targetType: ctx.entityKind,
      targetId: ctx.item.id,
      after: { login },
    });
    if (thread) {
      await conv.createMessage(pool, {
        threadId: thread.id,
        authorId: null,
        kind: "system",
        system: {
          event: kind === "request-review" ? "review_requested" : "assigned",
          params: { login, by: auth.user.displayName },
        },
      });
      await announceThread(thread.id);
    }
    // Re-read the item so the screen shows what the provider now says.
    if (
      await requestResync(
        pool,
        ctx.repo.connectionId,
        (
          await pool.query<{ external_id: string }>(
            "select external_id from repositories where id = $1",
            [ctx.repo.id],
          )
        ).rows[0]!.external_id,
      )
    )
      await notifySync(pool);
    return c.json({ ok: true });
  }
  app.post("/entities/:id/actions/request-review", (c) =>
    runAction(c, "request-review"),
  );
  app.post("/entities/:id/actions/assign", (c) => runAction(c, "assign"));

  return app;
}
