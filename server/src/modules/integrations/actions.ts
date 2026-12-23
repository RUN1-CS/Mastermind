import { createAdapter } from "../../adapters/index.ts";
import {
  ProviderAuthError,
  ProviderRejectedError,
  RateLimitError,
  TransientError,
} from "../../adapters/http.ts";
import { decryptSecret } from "../../crypto.ts";
import type { ConnectionRow } from "../../db/integrations.ts";
import { AppError } from "../../errors.ts";
import type { Services } from "../../services.ts";

export type ItemAction = "request-review" | "assign";

/**
 * Performs a write on GitHub or Gitea with the connection's write token, and turns every failure into a message
 * a person can act on. This is the only place that talks to a provider on someone's behalf.
 */
export async function performItemAction(
  services: Services,
  connection: ConnectionRow,
  target: {
    kind: "github" | "gitea";
    owner: string;
    name: string;
    number: number;
  },
  action: ItemAction,
  login: string,
): Promise<void> {
  if (!connection.write_token_enc)
    throw new AppError(
      "capability_unavailable",
      "This connection has no write token. An administrator can add one under Git connections.",
    );
  const adapter = createAdapter(target.kind, {
    baseUrl: connection.base_url,
    token: decryptSecret(
      connection.write_token_enc,
      services.config.MASTER_KEY,
    ),
  });
  const ref = { owner: target.owner, name: target.name };
  try {
    if (action === "request-review")
      await adapter.requestReview(ref, target.number, [login]);
    else await adapter.assign(ref, target.number, [login]);
  } catch (error) {
    if (error instanceof ProviderRejectedError)
      throw new AppError(
        "validation_failed",
        `The provider refused: ${error.message}`,
      );
    if (error instanceof ProviderAuthError)
      throw new AppError(
        "forbidden",
        "The write token was rejected or lacks permission for this repository",
      );
    if (error instanceof RateLimitError || error instanceof TransientError)
      throw new AppError(
        "rate_limited",
        "The provider could not be reached right now. Try again shortly.",
      );
    throw error;
  }
}
