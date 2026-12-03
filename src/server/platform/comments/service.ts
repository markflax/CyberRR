import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { forbidden, validation } from "@/server/errors";
import { mergeActivity } from "@/server/platform/records/activity";
import { adapterFor, parseRecordRef } from "@/server/platform/records/registry";
import { optionalId, parse, text } from "@/server/validation";

/**
 * Shared, append-only discussion on any registered record (ADR-020, ADR-023).
 *
 * Comments are not evidence. Who may comment, and who may read, is answered by the record's
 * adapter in the record registry, so a comment never reveals a record the caller cannot see.
 * Comments cannot be edited or removed (the runtime role has no UPDATE or DELETE on the table); a
 * correction is a new comment that points at an earlier one on the same record.
 */

export const MAX_COMMENT_CHARS = 4_000;

export const commentSchema = z.object({
  body: text(1, MAX_COMMENT_CHARS),
  correctsId: optionalId,
});

const PERSON = { select: { id: true, name: true, title: true } } as const;

export async function addComment(ctx: RequestContext, rawRef: unknown, raw: unknown, now: Date = new Date()) {
  const ref = parseRecordRef(rawRef);
  const input = parse(commentSchema, raw);
  const adapter = adapterFor(ref.type);
  const db = getDb();
  const record = await adapter.find(db, ctx, ref.id);
  if (!adapter.commentArc) throw forbidden(`Comments are not available on a ${adapter.noun.toLowerCase()}.`);
  record.require("comment");
  const arc = adapter.commentArc(record.id);
  if (input.correctsId) {
    const target = await db.comment.findFirst({ where: { id: input.correctsId, organizationId: ctx.organizationId, ...arc }, select: { id: true } });
    if (!target) {
      throw validation("The comment you are correcting was not found.", [{ path: "correctsId", message: `Not found on this ${adapter.noun.toLowerCase()}.` }]);
    }
  }
  return db.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { organizationId: ctx.organizationId, ...arc, correctsId: input.correctsId ?? null, body: input.body, authorId: ctx.userId, createdAt: now },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: `${record.audit.prefix}.comment_added`,
      recordType: record.audit.recordType,
      recordId: record.id,
      recordLabel: record.label,
      newValues: { commentId: comment.id, characters: input.body.length, correctsId: input.correctsId ?? null },
    });
    return { type: record.type, id: record.id, label: record.label, href: record.href, commentId: comment.id };
  });
}

/** Comments on a record the caller can see, newest first. */
export async function listComments(ctx: RequestContext, rawRef: unknown, take = 200) {
  const ref = parseRecordRef(rawRef);
  const adapter = adapterFor(ref.type);
  const db = getDb();
  const record = await adapter.find(db, ctx, ref.id);
  if (!adapter.commentArc) return [];
  return db.comment.findMany({
    where: { organizationId: ctx.organizationId, ...adapter.commentArc(record.id) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    include: { author: PERSON },
  });
}

/** A record's audit history merged with its comments, newest first, and whether the caller may comment. */
export async function listRecordTimeline(ctx: RequestContext, rawRef: unknown, take = 200) {
  const ref = parseRecordRef(rawRef);
  const adapter = adapterFor(ref.type);
  const record = await adapter.find(getDb(), ctx, ref.id);
  const [events, comments] = await Promise.all([adapter.activity(ctx, record.id, take), listComments(ctx, ref, take)]);
  return { entries: mergeActivity(events, comments), canComment: !!adapter.commentArc && record.can("comment") };
}

export type RecordTimeline = Awaited<ReturnType<typeof listRecordTimeline>>;
