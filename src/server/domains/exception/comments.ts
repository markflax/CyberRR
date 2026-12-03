import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import { requireOnException, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { validation } from "@/server/errors";
import { optionalId, parse, text } from "@/server/validation";
import { findExceptionForEvidence } from "./service";

/** Append-only discussion on an exception. Comments are not evidence and are not part of the shared evidence library. */

export const MAX_COMMENT_CHARS = 4_000;

export const exceptionCommentSchema = z.object({
  body: text(1, MAX_COMMENT_CHARS),
  correctsId: optionalId,
});

const PERSON = { select: { id: true, name: true, title: true } } as const;

/** Adds a comment. Comments cannot be edited or removed; a correction is a new comment that points at the earlier one. */
export async function addExceptionComment(ctx: RequestContext, exceptionId: string, raw: unknown, now: Date = new Date()) {
  const input = parse(exceptionCommentSchema, raw);
  const db = getDb();
  const ex = await findExceptionForEvidence(db, ctx, { id: exceptionId });
  requireOnException(ctx, "exception.comment", ex);
  if (input.correctsId) {
    const target = await db.comment.findFirst({ where: { id: input.correctsId, exceptionId: ex.id, organizationId: ctx.organizationId }, select: { id: true } });
    if (!target) throw validation("The comment you are correcting was not found.", [{ path: "correctsId", message: "Not found on this exception." }]);
  }
  return db.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { organizationId: ctx.organizationId, exceptionId: ex.id, correctsId: input.correctsId ?? null, body: input.body, authorId: ctx.userId, createdAt: now },
      select: { id: true },
    });
    await recordAudit(tx, ctx, {
      action: "exception.comment_added",
      recordType: "Exception",
      recordId: ex.id,
      recordLabel: ex.exceptionNumber,
      newValues: { commentId: comment.id, characters: input.body.length, correctsId: input.correctsId ?? null },
    });
    return { exceptionNumber: ex.exceptionNumber, commentId: comment.id };
  });
}

/** Comments on an exception the caller can see, newest first. */
export async function listExceptionComments(ctx: RequestContext, exceptionId: string, take = 200) {
  const db = getDb();
  const ex = await findExceptionForEvidence(db, ctx, { id: exceptionId });
  return db.comment.findMany({
    where: { exceptionId: ex.id, organizationId: ctx.organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    include: { author: PERSON },
  });
}
