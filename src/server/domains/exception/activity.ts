/** One entry of an exception's activity: an audit event or a comment, newest first. */
export type ActivityEntry<E, C> = { kind: "event"; at: Date; id: string; event: E } | { kind: "comment"; at: Date; id: string; comment: C };

/** Merges audit events and comments into one timeline, newest first, with a stable order for equal times. */
export function mergeActivity<E extends { id: string; occurredAt: Date }, C extends { id: string; createdAt: Date }>(
  events: readonly E[],
  comments: readonly C[],
): ActivityEntry<E, C>[] {
  const entries: ActivityEntry<E, C>[] = [
    ...events.map((event) => ({ kind: "event" as const, at: event.occurredAt, id: event.id, event })),
    ...comments.map((comment) => ({ kind: "comment" as const, at: comment.createdAt, id: comment.id, comment })),
  ];
  return entries.sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}
