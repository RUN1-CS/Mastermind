import * as client from "openid-client";
import type { ClaimMap } from "@mastermind/contracts";
import { decryptSecret, randomToken } from "../../crypto.ts";
import { addAssignment, findRoleByKey, getSetting } from "../../db/access.ts";
import {
  consumeFlow,
  createFlow,
  getProvider,
  type ProviderRow,
} from "../../db/oidc.ts";
import {
  createUser,
  findUserByEmail,
  findUserByIdentity,
  linkIdentity,
  recordLogin,
  type UserRow,
} from "../../db/users.ts";
import { transaction } from "../../db/pool.ts";
import { AppError } from "../../errors.ts";
import type { Services } from "../../services.ts";

type Discovered = { config: client.Configuration; at: number };
const discoveryCache = new Map<string, Discovered>();
const DISCOVERY_TTL_MS = 10 * 60_000;

export type SignInFailure =
  | "email_in_use"
  | "provider_unavailable"
  | "signin_failed"
  | "domain_not_allowed"
  | "account_disabled"
  | "email_missing";

export class SignInError extends Error {
  readonly reason: SignInFailure;
  constructor(reason: SignInFailure, message: string) {
    super(message);
    this.name = "SignInError";
    this.reason = reason;
  }
}

/** Turns a low-level discovery failure into something an operator can act on. */
export function explainDiscoveryError(error: unknown): string {
  const code = (error as { cause?: { code?: string } } | null)?.cause?.code;
  if (code === "OAUTH_HTTP_REQUEST_FORBIDDEN") {
    return "The identity provider address starts with http://. Use https://, or on a private network you fully trust set OIDC_ALLOW_INSECURE_HTTP=true.";
  }
  return error instanceof Error ? error.message : String(error);
}

export function redirectUri(services: Services, providerId: string): string {
  return `${new URL(services.config.PUBLIC_URL).origin}/api/v1/auth/oidc/${providerId}/callback`;
}

export async function discover(
  services: Services,
  provider: ProviderRow,
  fresh = false,
): Promise<client.Configuration> {
  // Keyed by everything that affects discovery, so editing a provider never serves stale settings.
  const cacheKey = [
    provider.id,
    provider.issuer,
    provider.client_id,
    provider.client_secret_enc,
  ].join("|");
  const cached = discoveryCache.get(cacheKey);
  if (!fresh && cached && Date.now() - cached.at < DISCOVERY_TTL_MS)
    return cached.config;
  const secret = provider.client_secret_enc
    ? decryptSecret(provider.client_secret_enc, services.config.MASTER_KEY)
    : undefined;
  // Plain http is refused in production unless the operator has explicitly opted in (OIDC_ALLOW_INSECURE_HTTP).
  const allowInsecure =
    services.config.NODE_ENV !== "production" ||
    services.config.OIDC_ALLOW_INSECURE_HTTP;
  const options = allowInsecure
    ? { execute: [client.allowInsecureRequests] }
    : undefined;
  const config = await client.discovery(
    new URL(provider.issuer),
    provider.client_id,
    secret,
    undefined,
    options,
  );
  discoveryCache.set(cacheKey, { config, at: Date.now() });
  return config;
}

/** Only same-site relative paths are accepted, so sign-in cannot be used as an open redirect. */
export function safeReturnTo(value: string | undefined): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return "/";
  return value;
}

export async function beginLogin(
  services: Services,
  providerId: string,
  returnTo: string | undefined,
): Promise<URL> {
  const provider = await getProvider(services.pool, providerId);
  if (!provider || !provider.enabled)
    throw new AppError("not_found", "Unknown sign-in provider");
  let config: client.Configuration;
  try {
    config = await discover(services, provider);
  } catch (error) {
    services.logger.warn(
      { err: error, provider: providerId, hint: explainDiscoveryError(error) },
      "identity provider discovery failed",
    );
    throw new SignInError(
      "provider_unavailable",
      "The identity provider could not be reached",
    );
  }
  const codeVerifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();
  await createFlow(services.pool, {
    state,
    providerId,
    codeVerifier,
    nonce,
    returnTo: safeReturnTo(returnTo),
  });
  return client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri(services, providerId),
    scope: provider.scopes,
    code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: "S256",
    state,
    nonce,
  });
}

function claimString(
  claims: Record<string, unknown>,
  name: string,
): string | undefined {
  const value = claims[name];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function claimList(claims: Record<string, unknown>, name: string): string[] {
  const value = claims[name];
  if (Array.isArray(value))
    return value.filter((v): v is string => typeof v === "string");
  return typeof value === "string" && value ? [value] : [];
}

export interface SignedInUser {
  user: UserRow;
  groups: string[];
  returnTo: string;
  created: boolean;
}

export async function completeLogin(
  services: Services,
  providerId: string,
  callbackPath: string,
): Promise<SignedInUser> {
  const currentUrl = new URL(
    callbackPath,
    new URL(services.config.PUBLIC_URL).origin,
  );
  const state = currentUrl.searchParams.get("state");
  const flow = state ? await consumeFlow(services.pool, state) : null;
  if (!flow || flow.provider_id !== providerId)
    throw new SignInError(
      "signin_failed",
      "Sign-in expired or was not started here",
    );

  const provider = await getProvider(services.pool, providerId);
  if (!provider || !provider.enabled)
    throw new SignInError("provider_unavailable", "Unknown sign-in provider");

  let claims: Record<string, unknown>;
  let issuer: string;
  try {
    const config = await discover(services, provider);
    const tokens = await client.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: flow.code_verifier,
      expectedState: state!,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    });
    claims = { ...tokens.claims() } as Record<string, unknown>;
    issuer = config.serverMetadata().issuer;
  } catch (error) {
    services.logger.warn(
      { err: error, provider: providerId },
      "sign-in token exchange failed",
    );
    throw new SignInError(
      "signin_failed",
      "The identity provider rejected the sign-in",
    );
  }

  const map: ClaimMap = provider.claim_map;
  const subject = String(claims["sub"]);
  const email = claimString(claims, map.email);
  const verified = claims["email_verified"];
  const groups = claimList(claims, map.groups);
  if (!email)
    throw new SignInError(
      "email_missing",
      "The identity provider did not return an email address",
    );
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (
    provider.allowed_domains.length > 0 &&
    !provider.allowed_domains.includes(domain)
  ) {
    throw new SignInError(
      "domain_not_allowed",
      "This email domain is not allowed",
    );
  }
  const displayName = claimString(claims, map.name) ?? email;
  const claimedLocale = claimString(claims, map.locale)
    ?.slice(0, 2)
    .toLowerCase();
  const locale =
    claimedLocale === "ja" || claimedLocale === "en" ? claimedLocale : null;

  const result = await transaction(services.pool, async (db) => {
    await db.query("select pg_advisory_xact_lock(7003)");
    let user = await findUserByIdentity(db, issuer, subject);
    let created = false;
    if (!user && provider.link_by_email && verified === true) {
      user = await findUserByEmail(db, email);
      if (user)
        await linkIdentity(db, {
          userId: user.id,
          providerId,
          issuer,
          subject,
        });
    }
    if (!user) {
      try {
        user = await createUser(db, { email, displayName, locale });
      } catch (error) {
        // The same address already belongs to someone who signed in another way. Merging is opt-in per provider.
        if ((error as { code?: string }).code === "23505")
          throw new SignInError(
            "email_in_use",
            "An account with this email already exists",
          );
        throw error;
      }
      await linkIdentity(db, { userId: user.id, providerId, issuer, subject });
      created = true;
      const setting = await getSetting<{ role: string | null }>(
        db,
        "access.defaultRole",
      );
      const role = setting?.role ? await findRoleByKey(db, setting.role) : null;
      if (role)
        await addAssignment(
          db,
          {
            subjectType: "user",
            subjectId: user.id,
            roleId: role.id,
            scope: { type: "org", id: null },
          },
          null,
        );
    }
    if (user.disabled)
      throw new SignInError("account_disabled", "This account is disabled");

    // Bootstrap: the configured email becomes Org Admin on its first verified sign-in.
    const bootstrap = services.config.BOOTSTRAP_ADMIN_EMAIL;
    if (
      bootstrap &&
      bootstrap.toLowerCase() === email.toLowerCase() &&
      verified !== false
    ) {
      const admin = await findRoleByKey(db, "org_admin");
      if (admin)
        await addAssignment(
          db,
          {
            subjectType: "user",
            subjectId: user.id,
            roleId: admin.id,
            scope: { type: "org", id: null },
          },
          null,
        );
    }
    await recordLogin(db, user.id, displayName);
    return { user, created };
  });
  return { ...result, groups, returnTo: flow.return_to };
}

export function newState() {
  return randomToken(16);
}
