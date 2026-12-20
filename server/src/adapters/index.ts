import type { ProviderKind } from "@mastermind/contracts";
import { createGiteaAdapter } from "./gitea.ts";
import { createGithubAdapter } from "./github.ts";
import type { GitProviderAdapter } from "./types.ts";

export type { GitProviderAdapter } from "./types.ts";

/** One adapter instance per connection. Adding GitLab or Bitbucket later means adding a case here. */
export function createAdapter(
  kind: ProviderKind,
  options: { baseUrl: string; token: string | null },
): GitProviderAdapter {
  switch (kind) {
    case "github":
      return createGithubAdapter(options);
    case "gitea":
      if (!options.token) throw new Error("A Gitea connection needs a token");
      return createGiteaAdapter({
        baseUrl: options.baseUrl,
        token: options.token,
      });
  }
}
