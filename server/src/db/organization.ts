import type {
  Channel,
  ChannelInput,
  Division,
  DivisionInput,
} from "@mastermind/contracts";
import {
  DEFAULT_CHANNELS,
  DEFAULT_DIVISIONS,
  DEFAULTS_VERSION,
} from "../seed/defaults.ts";
import type { Db } from "./pool.ts";

type DivisionRow = {
  id: string;
  key: string;
  slug: string;
  name: Division["name"];
  description: Division["description"];
  accent: string;
  icon: string;
  sort_order: number;
  archived: boolean;
  default_key: string | null;
  modified: boolean;
};
type ChannelRow = {
  id: string;
  key: string;
  division_id: string | null;
  slug: string;
  name: Channel["name"];
  charter: Channel["charter"];
  kind: Channel["kind"];
  view_permission: Channel["viewPermission"];
  sort_order: number;
  archived: boolean;
  default_key: string | null;
  modified: boolean;
};

const toDivision = (r: DivisionRow): Division => ({
  id: r.id,
  key: r.key,
  slug: r.slug,
  name: r.name,
  description: r.description,
  accent: r.accent,
  icon: r.icon,
  sortOrder: r.sort_order,
  archived: r.archived,
  isDefault: r.default_key !== null,
  modified: r.modified,
});
const toChannel = (r: ChannelRow): Channel => ({
  id: r.id,
  key: r.key,
  divisionId: r.division_id,
  slug: r.slug,
  name: r.name,
  charter: r.charter,
  kind: r.kind,
  viewPermission: r.view_permission,
  sortOrder: r.sort_order,
  archived: r.archived,
  isDefault: r.default_key !== null,
  modified: r.modified,
});

export async function listDivisions(db: Db): Promise<Division[]> {
  const { rows } = await db.query<DivisionRow>(
    "select * from divisions order by sort_order, lower(slug)",
  );
  return rows.map(toDivision);
}
export async function getDivision(
  db: Db,
  id: string,
): Promise<Division | null> {
  const { rows } = await db.query<DivisionRow>(
    "select * from divisions where id = $1",
    [id],
  );
  return rows[0] ? toDivision(rows[0]) : null;
}
export async function listChannels(db: Db): Promise<Channel[]> {
  const { rows } = await db.query<ChannelRow>(
    "select * from channels order by division_id nulls last, sort_order, lower(slug)",
  );
  return rows.map(toChannel);
}
export async function getChannel(db: Db, id: string): Promise<Channel | null> {
  const { rows } = await db.query<ChannelRow>(
    "select * from channels where id = $1",
    [id],
  );
  return rows[0] ? toChannel(rows[0]) : null;
}
export async function slugRedirects(db: Db): Promise<Record<string, string>> {
  const { rows } = await db.query<{ slug: string; current: string }>(
    "select h.slug, d.slug as current from division_slug_history h join divisions d on d.id = h.division_id where h.slug <> d.slug",
  );
  return Object.fromEntries(rows.map((r) => [r.slug, r.current]));
}

export async function createDivision(
  db: Db,
  input: DivisionInput,
): Promise<Division> {
  const key = `custom-${input.slug}-${crypto.randomUUID().slice(0, 6)}`;
  const { rows } = await db.query<DivisionRow>(
    `insert into divisions (key, slug, name, description, accent, icon, sort_order)
     values ($1, $2, $3, $4, $5, $6, coalesce((select max(sort_order) from divisions), 0) + 10) returning *`,
    [
      key,
      input.slug,
      JSON.stringify(input.name),
      JSON.stringify(input.description),
      input.accent,
      input.icon,
    ],
  );
  return toDivision(rows[0]!);
}

export async function updateDivision(
  db: Db,
  id: string,
  patch: Partial<DivisionInput>,
): Promise<Division | null> {
  const current = await getDivision(db, id);
  if (!current) return null;
  if (patch.slug && patch.slug !== current.slug) {
    await db.query(
      "insert into division_slug_history (slug, division_id) values ($1, $2) on conflict (slug) do update set division_id = $2",
      [current.slug, id],
    );
    await db.query("delete from division_slug_history where slug = $1", [
      patch.slug,
    ]);
  }
  const next = { ...current, ...patch };
  const { rows } = await db.query<DivisionRow>(
    `update divisions set slug = $2, name = $3, description = $4, accent = $5, icon = $6, modified = (default_key is not null), updated_at = now()
      where id = $1 returning *`,
    [
      id,
      next.slug,
      JSON.stringify(next.name),
      JSON.stringify(next.description),
      next.accent,
      next.icon,
    ],
  );
  return toDivision(rows[0]!);
}

export async function setDivisionArchived(
  db: Db,
  id: string,
  archived: boolean,
) {
  await db.query(
    "update divisions set archived = $2, modified = (default_key is not null), updated_at = now() where id = $1",
    [id, archived],
  );
}
export async function deleteDivision(db: Db, id: string) {
  await db.query("delete from divisions where id = $1", [id]);
}
export async function reorderDivisions(db: Db, ids: string[]) {
  for (const [index, id] of ids.entries())
    await db.query("update divisions set sort_order = $2 where id = $1", [
      id,
      (index + 1) * 10,
    ]);
}
export async function divisionHasActiveChannels(
  db: Db,
  id: string,
): Promise<boolean> {
  const { rows } = await db.query(
    "select 1 from channels where division_id = $1 and not archived limit 1",
    [id],
  );
  return rows.length > 0;
}

export async function createChannel(
  db: Db,
  input: ChannelInput,
): Promise<Channel> {
  const key = `custom-${input.slug}-${crypto.randomUUID().slice(0, 6)}`;
  const { rows } = await db.query<ChannelRow>(
    `insert into channels (key, division_id, slug, name, charter, kind, sort_order)
     values ($1, $2, $3, $4, $5, $6, coalesce((select max(sort_order) from channels where division_id is not distinct from $2), 0) + 10) returning *`,
    [
      key,
      input.divisionId,
      input.slug,
      JSON.stringify(input.name),
      JSON.stringify(input.charter),
      input.kind,
    ],
  );
  return toChannel(rows[0]!);
}
export async function updateChannel(
  db: Db,
  id: string,
  patch: Partial<Omit<ChannelInput, "divisionId">>,
): Promise<Channel | null> {
  const current = await getChannel(db, id);
  if (!current) return null;
  const next = { ...current, ...patch };
  const { rows } = await db.query<ChannelRow>(
    `update channels set slug = $2, name = $3, charter = $4, kind = $5, modified = (default_key is not null), updated_at = now()
      where id = $1 returning *`,
    [
      id,
      next.slug,
      JSON.stringify(next.name),
      JSON.stringify(next.charter),
      next.kind,
    ],
  );
  return toChannel(rows[0]!);
}
export async function setChannelArchived(
  db: Db,
  id: string,
  archived: boolean,
) {
  await db.query(
    "update channels set archived = $2, modified = (default_key is not null), updated_at = now() where id = $1",
    [id, archived],
  );
}
export async function deleteChannel(db: Db, id: string) {
  await db.query("delete from channels where id = $1", [id]);
}
export async function reorderChannels(db: Db, ids: string[]) {
  for (const [index, id] of ids.entries())
    await db.query("update channels set sort_order = $2 where id = $1", [
      id,
      (index + 1) * 10,
    ]);
}

/** Puts a shipped division or channel back to its default content and clears the modified flag. */
export async function resetDivision(
  db: Db,
  id: string,
): Promise<Division | null> {
  const current = await getDivision(db, id);
  const preset = DEFAULT_DIVISIONS.find((d) => d.key === current?.key);
  if (!current || !preset) return null;
  const { rows } = await db.query<DivisionRow>(
    `update divisions set slug = $2, name = $3, description = $4, accent = $5, icon = $6, archived = false, modified = false,
            default_version = $7, updated_at = now() where id = $1 returning *`,
    [
      id,
      preset.slug,
      JSON.stringify(preset.name),
      JSON.stringify(preset.description),
      preset.accent,
      preset.icon,
      DEFAULTS_VERSION,
    ],
  );
  return toDivision(rows[0]!);
}
export async function resetChannel(
  db: Db,
  id: string,
): Promise<Channel | null> {
  const current = await getChannel(db, id);
  const preset = DEFAULT_CHANNELS.find((c) => c.key === current?.key);
  if (!current || !preset) return null;
  const { rows } = await db.query<ChannelRow>(
    `update channels set slug = key, name = $2, charter = $3, kind = $4, view_permission = $5, archived = false, modified = false,
            default_version = $6, updated_at = now() where id = $1 returning *`,
    [
      id,
      JSON.stringify(preset.name),
      JSON.stringify(preset.charter),
      preset.kind,
      preset.viewPermission,
      DEFAULTS_VERSION,
    ],
  );
  return toChannel(rows[0]!);
}
