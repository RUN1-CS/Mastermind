import type { ClaimMap } from "@mastermind/contracts";
import type { Db } from "./pool.ts";

export interface ProviderRow {
  id: string;
  name: string;
  issuer: string;
  client_id: string;
  client_secret_enc: string;
  scopes: string;
  claim_map: ClaimMap;
  allowed_domains: string[];
  link_by_email: boolean;
  enabled: boolean;
}

export async function listProviders(db: Db, onlyEnabled = false) {
  const { rows } = await db.query<ProviderRow>(
    `select * from oidc_providers ${onlyEnabled ? "where enabled" : ""} order by name`,
  );
  return rows;
}

export async function getProvider(db: Db, id: string) {
  const { rows } = await db.query<ProviderRow>(
    "select * from oidc_providers where id = $1",
    [id],
  );
  return rows[0] ?? null;
}

export async function upsertProvider(
  db: Db,
  input: Omit<ProviderRow, "client_secret_enc"> & {
    client_secret_enc: string | null;
  },
) {
  await db.query(
    `insert into oidc_providers (id, name, issuer, client_id, client_secret_enc, scopes, claim_map, allowed_domains, link_by_email, enabled)
     values ($1, $2, $3, $4, coalesce($5, ''), $6, $7, $8, $9, $10)
     on conflict (id) do update set name = $2, issuer = $3, client_id = $4,
       client_secret_enc = coalesce($5, oidc_providers.client_secret_enc), scopes = $6, claim_map = $7,
       allowed_domains = $8, link_by_email = $9, enabled = $10, updated_at = now()`,
    [
      input.id,
      input.name,
      input.issuer,
      input.client_id,
      input.client_secret_enc,
      input.scopes,
      JSON.stringify(input.claim_map),
      input.allowed_domains,
      input.link_by_email,
      input.enabled,
    ],
  );
}

export async function deleteProvider(db: Db, id: string) {
  await db.query("delete from oidc_providers where id = $1", [id]);
}

export async function createFlow(
  db: Db,
  flow: {
    state: string;
    providerId: string;
    codeVerifier: string;
    nonce: string;
    returnTo: string;
  },
) {
  await db.query(
    `insert into oidc_flows (state, provider_id, code_verifier, nonce, return_to, expires_at)
     values ($1, $2, $3, $4, $5, now() + interval '10 minutes')`,
    [flow.state, flow.providerId, flow.codeVerifier, flow.nonce, flow.returnTo],
  );
}

/** A flow can be used once: reading it deletes it. */
export async function consumeFlow(db: Db, state: string) {
  const { rows } = await db.query<{
    provider_id: string;
    code_verifier: string;
    nonce: string;
    return_to: string;
  }>(
    "delete from oidc_flows where state = $1 and expires_at > now() returning provider_id, code_verifier, nonce, return_to",
    [state],
  );
  return rows[0] ?? null;
}
