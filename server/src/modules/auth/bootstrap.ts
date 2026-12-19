import { encryptSecret } from "../../crypto.ts";
import { listProviders, upsertProvider } from "../../db/oidc.ts";
import type { Services } from "../../services.ts";

/**
 * First start: if OIDC_* variables are set and no provider exists yet, create one from them.
 * Afterwards providers are managed in Admin and these variables are ignored.
 */
export async function ensureBootstrapProvider({
  config,
  pool,
  logger,
}: Services): Promise<void> {
  if (
    !config.OIDC_ISSUER ||
    !config.OIDC_CLIENT_ID ||
    !config.OIDC_CLIENT_SECRET
  )
    return;
  if ((await listProviders(pool)).length > 0) return;
  await upsertProvider(pool, {
    id: "default",
    name: "Single sign-on",
    issuer: config.OIDC_ISSUER,
    client_id: config.OIDC_CLIENT_ID,
    client_secret_enc: encryptSecret(
      config.OIDC_CLIENT_SECRET,
      config.MASTER_KEY,
    ),
    scopes: "openid email profile",
    claim_map: {
      email: "email",
      name: "name",
      groups: "groups",
      locale: "locale",
    },
    allowed_domains: [],
    link_by_email: false,
    enabled: true,
  });
  logger.info("created the first identity provider from OIDC_* settings");
}
