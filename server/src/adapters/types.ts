import type {
  CapabilityFlags,
  ProviderKind,
  ReviewState,
} from "@mastermind/contracts";

export interface RepoRef {
  owner: string;
  name: string;
}
export interface RemotePerson {
  login: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface RemoteRepo {
  externalId: string;
  owner: string;
  name: string;
  defaultBranch: string;
  visibility: "public" | "internal" | "private";
  archived: boolean;
  url: string;
}

export interface RemotePull {
  number: number;
  title: string;
  body: string;
  author: RemotePerson;
  state: "open" | "closed";
  draft: boolean;
  merged: boolean;
  labels: string[];
  milestone: string | null;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  url: string;
  headSha: string;
  requestedReviewers: RemotePerson[];
}

export interface RemoteReview {
  person: RemotePerson;
  state: ReviewState;
  submittedAt: string;
}
export interface RemoteChecks {
  total: number;
  passing: number;
  failing: number;
  pending: number;
  source: "check_run" | "commit_status";
}

export interface RemoteIssue {
  number: number;
  title: string;
  body: string;
  author: RemotePerson;
  assignees: RemotePerson[];
  state: "open" | "closed";
  labels: string[];
  milestone: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  url: string;
}

export interface ProbeResult {
  identity: string;
  serverVersion: string | null;
  capabilities: CapabilityFlags;
  /** Things the probe could not establish, shown to the admin instead of guessed. */
  notes: string[];
}

/**
 * Everything the app needs from a Git provider. GitHub and Gitea implement it; the rest of the
 * server never sees provider-specific payloads. Only the integrations module imports adapters.
 */
export interface GitProviderAdapter {
  readonly kind: ProviderKind;
  probe(): Promise<ProbeResult>;
  listRepositories(orgs: string[]): Promise<RemoteRepo[]>;
  /** Newest first. Stops paging once items are older than updatedSince. */
  listPullRequests(
    repo: RepoRef,
    options: { state: "open" | "closed" | "all"; updatedSince: Date | null },
  ): Promise<RemotePull[]>;
  getPullStats(
    repo: RepoRef,
    number: number,
  ): Promise<{ additions: number; deletions: number; changedFiles: number }>;
  listReviews(repo: RepoRef, number: number): Promise<RemoteReview[]>;
  getChecks(repo: RepoRef, headSha: string): Promise<RemoteChecks>;
  listIssues(
    repo: RepoRef,
    options: { state: "open" | "closed" | "all"; updatedSince: Date | null },
  ): Promise<RemoteIssue[]>;
  /** Writes use the connection's separate write token. */
  requestReview(repo: RepoRef, number: number, logins: string[]): Promise<void>;
  /** Adds assignees, keeping the existing ones. */
  assign(repo: RepoRef, number: number, logins: string[]): Promise<void>;
  /** Requests left in the current window, when the provider says. */
  rateLimitRemaining(): number | null;
}
