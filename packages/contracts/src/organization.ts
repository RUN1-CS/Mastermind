import { z } from "zod";
import { LocalizedNameSchema } from "./locale.ts";
import { PermissionSchema } from "./access.ts";

export const SlugSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "lowercase letters, digits and single hyphens",
  );
export const AccentSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "a hex color such as #3f86f0");
const Description = z.object({
  en: z.string().trim().max(200),
  ja: z.string().trim().max(200),
});
const Charter = z.object({
  en: z.string().trim().min(1).max(600),
  ja: z.string().trim().min(1).max(600),
});
const IconSchema = z
  .string()
  .regex(/^[a-z0-9-]+$/)
  .max(32);

export const DivisionSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  slug: SlugSchema,
  name: LocalizedNameSchema,
  description: Description,
  accent: AccentSchema,
  icon: IconSchema,
  sortOrder: z.number().int(),
  archived: z.boolean(),
  /** Shipped with the product (can be archived and reset, never deleted). */
  isDefault: z.boolean(),
  /** An admin has changed it since it was seeded. */
  modified: z.boolean(),
});
export type Division = z.infer<typeof DivisionSchema>;

export const DivisionInputSchema = z.object({
  slug: SlugSchema,
  name: LocalizedNameSchema,
  description: Description,
  accent: AccentSchema,
  icon: IconSchema,
});
export type DivisionInput = z.infer<typeof DivisionInputSchema>;
export const DivisionPatchSchema = DivisionInputSchema.partial();

export const CHANNEL_KINDS = ["standard", "announcement", "system"] as const;

export const ChannelSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  /** Null for workspace-wide channels. */
  divisionId: z.uuid().nullable(),
  slug: SlugSchema,
  name: LocalizedNameSchema,
  charter: Charter,
  kind: z.enum(CHANNEL_KINDS),
  /** Extra permission needed to see the channel (admin channels). Null means ordinary visibility. */
  viewPermission: PermissionSchema.nullable(),
  sortOrder: z.number().int(),
  archived: z.boolean(),
  isDefault: z.boolean(),
  modified: z.boolean(),
});
export type Channel = z.infer<typeof ChannelSchema>;

export const ChannelInputSchema = z.object({
  divisionId: z.uuid().nullable(),
  slug: SlugSchema,
  name: LocalizedNameSchema,
  charter: Charter,
  kind: z.enum(["standard", "announcement"]),
});
export type ChannelInput = z.infer<typeof ChannelInputSchema>;
export const ChannelPatchSchema = ChannelInputSchema.omit({
  divisionId: true,
}).partial();

export const ReorderSchema = z.object({ ids: z.array(z.uuid()).min(1) });

/** Everything the navigation needs, filtered to what the signed-in person may see. */
export const WorkspaceSchema = z.object({
  divisions: z.array(DivisionSchema),
  channels: z.array(ChannelSchema),
  /** Old division slugs that now belong to another slug, so bookmarks keep working. */
  slugRedirects: z.record(z.string(), z.string()),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;
