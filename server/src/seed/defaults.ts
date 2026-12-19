import type { Permission } from "@mastermind/contracts";

/**
 * Defaults shipped with the product, as data. Bump DEFAULTS_VERSION when this file changes:
 * unmodified items are updated to the new version, admin-modified items are never overwritten.
 */
export const DEFAULTS_VERSION = 1;

interface Text {
  en: string;
  ja: string;
}

export interface DefaultDivision {
  key: string;
  slug: string;
  name: Text;
  description: Text;
  accent: string;
  icon: string;
}

export interface DefaultChannel {
  key: string;
  /** Key of the division it belongs to; null for workspace-wide channels. */
  division: string | null;
  kind: "standard" | "announcement" | "system";
  viewPermission: Permission | null;
  name: Text;
  charter: Text;
}

export const DEFAULT_DIVISIONS: DefaultDivision[] = [
  {
    key: "architecture",
    slug: "architecture",
    accent: "#8b6cf0",
    icon: "blocks",
    name: {
      en: "Architecture & Tech Leadership",
      ja: "アーキテクチャ・技術リーダーシップ",
    },
    description: {
      en: "Cross-repository decisions, API contracts, technical debt and dependencies between teams.",
      ja: "リポジトリをまたぐ意思決定、API契約、技術的負債、チーム間の依存関係。",
    },
  },
  {
    key: "software",
    slug: "software",
    accent: "#3f86f0",
    icon: "code-xml",
    name: { en: "Software Engineering", ja: "ソフトウェアエンジニアリング" },
    description: {
      en: "Feature and bug work: pull request flow, reviews, builds and milestones.",
      ja: "機能開発とバグ修正：プルリクエストの流れ、レビュー、ビルド、マイルストーン。",
    },
  },
  {
    key: "security",
    slug: "security",
    accent: "#ee6a52",
    icon: "shield-check",
    name: {
      en: "Security Engineering & Ops",
      ja: "セキュリティエンジニアリング・運用",
    },
    description: {
      en: "Vulnerabilities, secret and policy gates, remediation deadlines and security patches.",
      ja: "脆弱性、シークレットとポリシーゲート、対応期限、セキュリティパッチ。",
    },
  },
  {
    key: "infrastructure",
    slug: "infrastructure",
    accent: "#d9a032",
    icon: "server",
    name: {
      en: "Infrastructure Engineering",
      ja: "インフラストラクチャエンジニアリング",
    },
    description: {
      en: "Infrastructure as code, pipelines, environments, runners and outage follow-up.",
      ja: "IaC、パイプライン、環境、ランナー、障害後のフォローアップ。",
    },
  },
  {
    key: "quality",
    slug: "quality",
    accent: "#33b383",
    icon: "flask-conical",
    name: { en: "Quality Engineering", ja: "品質エンジニアリング" },
    description: {
      en: "Release readiness, test failures and flakiness, and defect triage.",
      ja: "リリース準備、テストの失敗と不安定さ、不具合のトリアージ。",
    },
  },
];

const std = (
  division: string,
  key: string,
  ja: string,
  en: string,
  jaCharter: string,
): DefaultChannel => ({
  key,
  division,
  kind: "standard",
  viewPermission: null,
  name: { en: key, ja },
  charter: { en, ja: jaCharter },
});

export const DEFAULT_CHANNELS: DefaultChannel[] = [
  std(
    "architecture",
    "rfc-adr-decisions",
    "RFC・ADR決定",
    "Decisions on RFCs and ADRs: what was proposed, who signed off and what was decided. Mark the decision reply so it is easy to find.",
    "RFCとADRの決定の場です。提案内容、承認者、結論を記録します。結論の返信には決定マークを付けて、後から探しやすくします。",
  ),
  std(
    "architecture",
    "breaking-changes",
    "破壊的変更",
    "Announce and discuss changes that break APIs, schemas or contracts, and which teams must act.",
    "API、スキーマ、契約を壊す変更と、対応が必要なチームについて共有・議論します。",
  ),
  std(
    "architecture",
    "cross-org-dependencies",
    "組織横断の依存関係",
    "Track dependencies between repositories and divisions, and who is blocked on whom.",
    "リポジトリや部門をまたぐ依存関係と、誰が誰を待っているかを追跡します。",
  ),
  std(
    "software",
    "pr-reviews",
    "PRレビュー",
    "Review requests and review discussion. Share a pull request thread here when you need more eyes.",
    "レビュー依頼とレビューに関する議論の場です。もっと多くの目が必要なプルリクエストのスレッドをここで共有します。",
  ),
  std(
    "software",
    "build-and-flow",
    "ビルドとフロー",
    "CI health and the flow of pull requests from draft to merge.",
    "CIの状態と、ドラフトからマージまでのプルリクエストの流れを扱います。",
  ),
  std(
    "software",
    "feature-triage",
    "機能のトリアージ",
    "Triage new features and bugs: priority, owner and milestone.",
    "新しい機能やバグのトリアージを行い、優先度、担当者、マイルストーンを決めます。",
  ),
  std(
    "security",
    "vuln-and-sla",
    "脆弱性とSLA",
    "Open vulnerabilities, owners and remediation deadlines. Items close to their deadline surface here.",
    "未解決の脆弱性、担当者、対応期限を扱います。期限が近い項目がここに表示されます。",
  ),
  std(
    "security",
    "secret-and-policy-gates",
    "シークレットとポリシーゲート",
    "Secret leaks and policy gate failures. Never paste the secret itself.",
    "シークレットの漏えいとポリシーゲートの失敗を扱います。シークレットそのものは絶対に貼り付けないでください。",
  ),
  std(
    "security",
    "incident-response",
    "インシデント対応",
    "Coordinate security incidents: owner, status and next action.",
    "セキュリティインシデントの担当者、状況、次のアクションを調整します。",
  ),
  std(
    "infrastructure",
    "iac-and-deployments",
    "IaCとデプロイ",
    "Infrastructure-as-code and pipeline changes, dry-run results and rollback plans.",
    "IaCとパイプラインの変更、ドライランの結果、ロールバック計画を扱います。",
  ),
  std(
    "infrastructure",
    "runners-and-drift",
    "ランナーとドリフト",
    "Runner capacity and environment drift.",
    "ランナーの容量と環境のドリフトを扱います。",
  ),
  std(
    "infrastructure",
    "outage-followups",
    "障害のフォローアップ",
    "Postmortem items and follow-up work after outages.",
    "障害後のポストモーテム項目とフォローアップ作業を扱います。",
  ),
  std(
    "quality",
    "release-readiness",
    "リリース準備",
    "Regression gate status and sign-off for upcoming releases.",
    "次のリリースに向けたリグレッションゲートの状態と承認を扱います。",
  ),
  std(
    "quality",
    "test-failures-and-flakiness",
    "テスト失敗とフレーク",
    "Failing and flaky tests, and who is fixing them.",
    "失敗しているテストや不安定なテストと、その修正担当者を扱います。",
  ),
  std(
    "quality",
    "defect-triage",
    "不具合のトリアージ",
    "Triage defects and regressions: severity, reproduction steps and affected version.",
    "不具合とリグレッションの重大度、再現手順、影響バージョンを判断します。",
  ),
  {
    key: "admin-integrations-and-sync",
    division: null,
    kind: "system",
    viewPermission: "integrations.manage",
    name: { en: "admin-integrations-and-sync", ja: "管理：連携と同期" },
    charter: {
      en: "GitHub and Gitea connection health, token expiry, rate limits and sync lag. Never post tokens here.",
      ja: "GitHubとGiteaの接続状態、トークンの期限、レート制限、同期の遅延を扱います。トークンは絶対に投稿しないでください。",
    },
  },
  {
    key: "admin-rules-and-taxonomy",
    division: null,
    kind: "system",
    viewPermission: "rules.manage",
    name: { en: "admin-rules-and-taxonomy", ja: "管理：ルールと分類" },
    charter: {
      en: "Label and path rules, SLA thresholds and notification routing: proposals and approvals.",
      ja: "ラベルとパスのルール、SLAのしきい値、通知ルーティングの提案と承認を扱います。",
    },
  },
  {
    key: "admin-access-and-audit",
    division: null,
    kind: "system",
    viewPermission: "audit.view",
    name: { en: "admin-access-and-audit", ja: "管理：アクセスと監査" },
    charter: {
      en: "Roles, visibility, audit exports and policy changes.",
      ja: "ロール、公開範囲、監査エクスポート、ポリシーの変更を扱います。",
    },
  },
  {
    key: "admin-announcements-en-ja",
    division: null,
    kind: "announcement",
    viewPermission: null,
    name: { en: "admin-announcements-en-ja", ja: "お知らせ（英語・日本語）" },
    charter: {
      en: "Workspace-wide announcements, always in English and Japanese.",
      ja: "ワークスペース全体のお知らせです。英語と日本語の両方で投稿します。",
    },
  },
];

const everyday: Permission[] = [
  "division.view",
  "channel.post",
  "issue.triage",
  "review.request",
  "alert.claim",
  "alert.escalate",
];

export interface DefaultRole {
  key: string;
  name: Text;
  permissions: Permission[];
}

export const DEFAULT_ROLES: DefaultRole[] = [
  {
    key: "org_admin",
    name: { en: "Org Admin", ja: "組織管理者" },
    permissions: [
      "division.view",
      "channel.post",
      "channel.manage",
      "division.manage",
      "issue.triage",
      "review.request",
      "alert.claim",
      "alert.escalate",
      "rules.manage",
      "sla.manage",
      "integrations.manage",
      "access.manage",
      "audit.view",
      "audit.export",
      "theme.manage",
      "announcement.publish",
    ],
  },
  {
    key: "division_lead",
    name: { en: "Division Lead", ja: "部門リード" },
    permissions: [...everyday, "channel.manage", "rules.manage", "sla.manage"],
  },
  {
    key: "member",
    name: { en: "Member", ja: "メンバー" },
    permissions: everyday,
  },
  {
    key: "watcher",
    name: { en: "Watcher", ja: "ウォッチャー" },
    permissions: ["division.view"],
  },
  {
    key: "auditor",
    name: { en: "Auditor", ja: "監査担当" },
    permissions: ["division.view", "audit.view", "audit.export"],
  },
  {
    key: "integration_admin",
    name: { en: "Integration Admin", ja: "連携管理者" },
    permissions: ["division.view", "integrations.manage"],
  },
];

/** Role given to everyone who signs in for the first time. Admins can change it in settings. */
export const DEFAULT_ROLE_FOR_NEW_USERS = "member";
