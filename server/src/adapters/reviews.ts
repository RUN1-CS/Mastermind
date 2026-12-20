import type { ReviewState } from "@mastermind/contracts";
import type { RemotePerson, RemoteReview } from "./types.ts";

/** One state per reviewer: their latest decision wins, but a bare comment never hides an approval. */
export function latestReviewStates(
  reviews: RemoteReview[],
  requested: RemotePerson[],
): Array<{ person: RemotePerson; state: ReviewState }> {
  const sorted = [...reviews].sort((a, b) =>
    a.submittedAt.localeCompare(b.submittedAt),
  );
  const byLogin = new Map<
    string,
    { person: RemotePerson; state: ReviewState }
  >();
  for (const review of sorted) {
    const previous = byLogin.get(review.person.login);
    if (
      review.state === "commented" &&
      previous &&
      previous.state !== "commented" &&
      previous.state !== "pending"
    )
      continue;
    byLogin.set(review.person.login, {
      person: review.person,
      state: review.state,
    });
  }
  for (const person of requested)
    if (!byLogin.has(person.login))
      byLogin.set(person.login, { person, state: "pending" });
  return [...byLogin.values()];
}
