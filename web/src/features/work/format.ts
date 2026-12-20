/** "3 minutes ago" / "3分前" in the reader's language. */
export function relativeTime(
  iso: string,
  locale: string,
  now: Date = new Date(),
): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(
    locale === "ja" ? "ja-JP" : "en",
    { numeric: "auto" },
  );
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size)
      return formatter.format(Math.round(seconds / size), unit);
  return formatter.format(seconds, "second");
}

/** Review summary for a pull request: the state that needs attention comes first. */
export function reviewSummary(
  reviewers: Array<{ state: string }>,
): "changes_requested" | "approved" | "pending" | "commented" | "none" {
  if (reviewers.some((r) => r.state === "changes_requested"))
    return "changes_requested";
  if (
    reviewers.length > 0 &&
    reviewers.every((r) => r.state === "approved" || r.state === "dismissed")
  )
    return reviewers.some((r) => r.state === "approved") ? "approved" : "none";
  if (reviewers.some((r) => r.state === "pending")) return "pending";
  if (reviewers.some((r) => r.state === "commented")) return "commented";
  return "none";
}

export type ChecksState = "none" | "failing" | "pending" | "passing";
export function checksState(checks: {
  total: number;
  failing: number;
  pending: number;
}): ChecksState {
  if (checks.total === 0) return "none";
  if (checks.failing > 0) return "failing";
  return checks.pending > 0 ? "pending" : "passing";
}
