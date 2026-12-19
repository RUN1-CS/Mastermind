import { z } from "zod";
import { GrantSchema, PermissionSchema, ScopeSchema } from "./access.ts";
import { LocaleSchema, LocalizedNameSchema } from "./locale.ts";
import { SlugSchema } from "./organization.ts";

export const MeSchema = z.object({
  user: z.object({
    id: z.uuid(),
    email: z.string(),
    displayName: z.string(),
    locale: LocaleSchema.nullable(),
  }),
  grants: z.array(GrantSchema),
});
export type Me = z.infer<typeof MeSchema>;

export const PublicProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export const PublicProvidersSchema = z.object({
  providers: z.array(PublicProviderSchema),
});

export const ClaimMapSchema = z.object({
  email: z.string().min(1).default("email"),
  name: z.string().min(1).default("name"),
  groups: z.string().min(1).default("groups"),
  locale: z.string().min(1).default("locale"),
});
export type ClaimMap = z.infer<typeof ClaimMapSchema>;

export const OidcProviderSchema = z.object({
  id: SlugSchema,
  name: z.string().min(1).max(60),
  issuer: z.url(),
  clientId: z.string().min(1),
  /** The secret is write-only: the API only says whether one is stored. */
  hasSecret: z.boolean(),
  scopes: z.string().min(1),
  claimMap: ClaimMapSchema,
  allowedDomains: z.array(z.string()),
  linkByEmail: z.boolean(),
  enabled: z.boolean(),
});
export type OidcProvider = z.infer<typeof OidcProviderSchema>;

export const OidcProviderInputSchema = z.object({
  id: SlugSchema,
  name: z.string().trim().min(1).max(60),
  issuer: z.url(),
  clientId: z.string().trim().min(1),
  /** Omit on update to keep the stored secret. */
  clientSecret: z.string().min(1).optional(),
  scopes: z.string().trim().min(1).default("openid email profile"),
  claimMap: ClaimMapSchema.default({
    email: "email",
    name: "name",
    groups: "groups",
    locale: "locale",
  }),
  allowedDomains: z.array(z.string().trim().toLowerCase().min(1)).default([]),
  linkByEmail: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type OidcProviderInput = z.infer<typeof OidcProviderInputSchema>;

export const RoleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: LocalizedNameSchema,
  builtin: z.boolean(),
  permissions: z.array(PermissionSchema),
});
export type Role = z.infer<typeof RoleSchema>;

export const AssignmentSchema = z.object({
  id: z.uuid(),
  subjectType: z.enum(["user", "group"]),
  subjectId: z.string(),
  roleId: z.uuid(),
  scope: ScopeSchema,
});
export type Assignment = z.infer<typeof AssignmentSchema>;

export const AssignmentInputSchema = AssignmentSchema.omit({ id: true });

export const AdminUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  disabled: z.boolean(),
  lastLoginAt: z.iso.datetime({ offset: true }).nullable(),
});
export type AdminUser = z.infer<typeof AdminUserSchema>;

export const AccessOverviewSchema = z.object({
  users: z.array(AdminUserSchema),
  roles: z.array(RoleSchema),
  assignments: z.array(AssignmentSchema),
});
export type AccessOverview = z.infer<typeof AccessOverviewSchema>;
