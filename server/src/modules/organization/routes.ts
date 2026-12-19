import { Hono, type Context } from "hono";
import type { ZodType } from "zod";
import {
  ChannelInputSchema,
  ChannelPatchSchema,
  DivisionInputSchema,
  DivisionPatchSchema,
  ReorderSchema,
  can,
  type Workspace,
} from "@mastermind/contracts";
import * as db from "../../db/organization.ts";
import { AppError } from "../../errors.ts";
import type { AppEnv, Services } from "../../services.ts";
import { requireAuth, requirePermission } from "../auth/guards.ts";
import { visibleWorkspace } from "./visibility.ts";

export async function readJson<T>(c: Context, schema: ZodType<T>): Promise<T> {
  const raw = await c.req.json().catch(() => {
    throw new AppError("validation_failed", "Request body must be valid JSON");
  });
  return schema.parse(raw);
}

/** Turns a unique-constraint violation into a readable conflict. */
export async function conflictOnDuplicate<T>(
  work: () => Promise<T>,
  message: string,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new AppError("conflict", message);
    throw error;
  }
}

export function organizationRoutes(services: Services) {
  const app = new Hono<AppEnv>();
  const pool = services.pool;

  app.get("/workspace", async (c) => {
    const auth = requireAuth(c);
    const [divisions, channels, slugRedirects] = await Promise.all([
      db.listDivisions(pool),
      db.listChannels(pool),
      db.slugRedirects(pool),
    ]);
    const body: Workspace = {
      ...visibleWorkspace(auth.grants, divisions, channels),
      slugRedirects,
    };
    return c.json(body);
  });

  // ---- divisions ----
  app.post("/admin/divisions", async (c) => {
    requirePermission(c, "division.manage");
    const input = await readJson(c, DivisionInputSchema);
    const created = await conflictOnDuplicate(
      () => db.createDivision(pool, input),
      "That slug is already used by a division",
    );
    await services.audit(c, {
      action: "division.create",
      targetType: "division",
      targetId: created.id,
      after: created,
    });
    return c.json(created, 201);
  });

  app.patch("/admin/divisions/:id", async (c) => {
    requirePermission(c, "division.manage");
    const before = await db.getDivision(pool, c.req.param("id"));
    if (!before) throw new AppError("not_found", "Division not found");
    const patch = await readJson(c, DivisionPatchSchema);
    const after = await conflictOnDuplicate(
      () => db.updateDivision(pool, before.id, patch),
      "That slug is already used by a division",
    );
    await services.audit(c, {
      action: "division.update",
      targetType: "division",
      targetId: before.id,
      before,
      after,
    });
    return c.json(after);
  });

  app.post("/admin/divisions/reorder", async (c) => {
    requirePermission(c, "division.manage");
    const { ids } = await readJson(c, ReorderSchema);
    await db.reorderDivisions(pool, ids);
    await services.audit(c, {
      action: "division.reorder",
      targetType: "division",
      after: ids,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/divisions/:id/archive", async (c) => {
    requirePermission(c, "division.manage");
    const division = await db.getDivision(pool, c.req.param("id"));
    if (!division) throw new AppError("not_found", "Division not found");
    await db.setDivisionArchived(pool, division.id, true);
    await services.audit(c, {
      action: "division.archive",
      targetType: "division",
      targetId: division.id,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/divisions/:id/restore", async (c) => {
    requirePermission(c, "division.manage");
    const division = await db.getDivision(pool, c.req.param("id"));
    if (!division) throw new AppError("not_found", "Division not found");
    await db.setDivisionArchived(pool, division.id, false);
    await services.audit(c, {
      action: "division.restore",
      targetType: "division",
      targetId: division.id,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/divisions/:id/reset", async (c) => {
    requirePermission(c, "division.manage");
    const before = await db.getDivision(pool, c.req.param("id"));
    if (!before) throw new AppError("not_found", "Division not found");
    if (!before.isDefault)
      throw new AppError(
        "conflict",
        "Only divisions that ship with the product have defaults to return to",
      );
    const after = await conflictOnDuplicate(
      () => db.resetDivision(pool, before.id),
      "The default slug is used by another division",
    );
    await services.audit(c, {
      action: "division.reset",
      targetType: "division",
      targetId: before.id,
      before,
      after,
    });
    return c.json(after);
  });

  app.delete("/admin/divisions/:id", async (c) => {
    requirePermission(c, "division.manage");
    const division = await db.getDivision(pool, c.req.param("id"));
    if (!division) throw new AppError("not_found", "Division not found");
    if (division.isDefault)
      throw new AppError(
        "conflict",
        "Divisions that ship with the product can be archived, not deleted",
      );
    if (!division.archived)
      throw new AppError("conflict", "Archive the division before deleting it");
    // Once repositories exist, deletion will also require that none are owned by this division.
    await db.deleteDivision(pool, division.id);
    await services.audit(c, {
      action: "division.delete",
      targetType: "division",
      targetId: division.id,
      before: division,
    });
    return c.json({ ok: true });
  });

  // ---- channels ----
  app.post("/admin/channels", async (c) => {
    const input = await readJson(c, ChannelInputSchema);
    requirePermission(c, "channel.manage", { divisionId: input.divisionId });
    if (input.divisionId && !(await db.getDivision(pool, input.divisionId)))
      throw new AppError("not_found", "Division not found");
    const created = await conflictOnDuplicate(
      () => db.createChannel(pool, input),
      "That slug is already used by a channel here",
    );
    await services.audit(c, {
      action: "channel.create",
      targetType: "channel",
      targetId: created.id,
      after: created,
    });
    return c.json(created, 201);
  });

  async function manageable(c: Context<AppEnv>) {
    const channel = await db.getChannel(pool, c.req.param("id") ?? "");
    if (!channel) throw new AppError("not_found", "Channel not found");
    const auth = requireAuth(c);
    if (
      !can(auth.grants, "channel.manage", {
        divisionId: channel.divisionId,
        channelId: channel.id,
      })
    ) {
      throw new AppError("forbidden", "You do not have permission to do this", {
        permission: "channel.manage",
      });
    }
    return channel;
  }

  app.patch("/admin/channels/:id", async (c) => {
    const before = await manageable(c);
    const patch = await readJson(c, ChannelPatchSchema);
    if (before.kind === "system" && patch.kind)
      throw new AppError("conflict", "A system channel keeps its kind");
    const after = await conflictOnDuplicate(
      () => db.updateChannel(pool, before.id, patch),
      "That slug is already used by a channel here",
    );
    await services.audit(c, {
      action: "channel.update",
      targetType: "channel",
      targetId: before.id,
      before,
      after,
    });
    return c.json(after);
  });

  app.post("/admin/channels/reorder", async (c) => {
    requirePermission(c, "channel.manage");
    const { ids } = await readJson(c, ReorderSchema);
    await db.reorderChannels(pool, ids);
    await services.audit(c, {
      action: "channel.reorder",
      targetType: "channel",
      after: ids,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/channels/:id/archive", async (c) => {
    const channel = await manageable(c);
    if (channel.kind === "system")
      throw new AppError("conflict", "System channels cannot be archived");
    await db.setChannelArchived(pool, channel.id, true);
    await services.audit(c, {
      action: "channel.archive",
      targetType: "channel",
      targetId: channel.id,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/channels/:id/restore", async (c) => {
    const channel = await manageable(c);
    await db.setChannelArchived(pool, channel.id, false);
    await services.audit(c, {
      action: "channel.restore",
      targetType: "channel",
      targetId: channel.id,
    });
    return c.json({ ok: true });
  });

  app.post("/admin/channels/:id/reset", async (c) => {
    const before = await manageable(c);
    if (!before.isDefault)
      throw new AppError(
        "conflict",
        "Only channels that ship with the product have defaults to return to",
      );
    const after = await db.resetChannel(pool, before.id);
    await services.audit(c, {
      action: "channel.reset",
      targetType: "channel",
      targetId: before.id,
      before,
      after,
    });
    return c.json(after);
  });

  app.delete("/admin/channels/:id", async (c) => {
    const channel = await manageable(c);
    if (channel.kind === "system")
      throw new AppError("conflict", "System channels cannot be deleted");
    if (channel.isDefault)
      throw new AppError(
        "conflict",
        "Channels that ship with the product can be archived, not deleted",
      );
    if (!channel.archived)
      throw new AppError("conflict", "Archive the channel before deleting it");
    await db.deleteChannel(pool, channel.id);
    await services.audit(c, {
      action: "channel.delete",
      targetType: "channel",
      targetId: channel.id,
      before: channel,
    });
    return c.json({ ok: true });
  });

  return app;
}
