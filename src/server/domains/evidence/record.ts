import { label as words } from "@/lib/format";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { AppError, forbidden } from "@/server/errors";
import type { RecordAdapter, RecordHandle } from "@/server/platform/records/types";
import { searchVisible } from "@/server/platform/search/match";
import { findLibraryEvidenceRecord, libraryVisibilityWhere, listEvidenceActivity } from "./service";

/**
 * The evidence library's adapter in the record registry (G7). A document is a record when the
 * caller can see it in the library: `evidence.view`, then uploader or owner, or cleared for it and
 * able to see a record it supports (ADR-025). Documents take no comments through the registry.
 */

const href = (evidenceNumber: string) => `/evidence/${evidenceNumber}`;

function handle(doc: { id: string; evidenceNumber: string; title: string; classification: RecordHandle["classification"] }): RecordHandle {
  return {
    type: "EVIDENCE",
    id: doc.id,
    label: doc.evidenceNumber,
    title: doc.title,
    href: href(doc.evidenceNumber),
    classification: doc.classification,
    audit: { prefix: "evidence", recordType: "Evidence" },
    can: () => false,
    require: () => {
      throw forbidden("Documents in the evidence library take no comments.");
    },
  };
}

export const evidenceRecords: RecordAdapter<"EVIDENCE"> = {
  type: "EVIDENCE",
  noun: "Evidence document",
  href,
  async find(db, ctx, id) {
    return handle(await findLibraryEvidenceRecord(db, ctx, id));
  },
  async canView(ctx, id) {
    try {
      await findLibraryEvidenceRecord(getDb(), ctx, id);
      return true;
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return false;
      throw e;
    }
  },
  visibilityWhere: (ctx: RequestContext) => libraryVisibilityWhere(ctx),
  async search(ctx, query, limit) {
    if (!can(ctx, "evidence.view")) return [];
    const rows = await searchVisible("Evidence", ctx.organizationId, query, limit, (ids) =>
      getDb().evidence.findMany({
        where: { AND: [libraryVisibilityWhere(ctx), { id: { in: ids } }] },
        select: { id: true, evidenceNumber: true, title: true, versions: { orderBy: { version: "desc" }, take: 1, select: { classification: true } } },
      }),
    );
    return rows.flatMap((r) => {
      const latest = r.versions[0];
      return latest ? [{ type: "EVIDENCE" as const, id: r.id, label: r.evidenceNumber, title: r.title, href: href(r.evidenceNumber), classification: latest.classification }] : [];
    });
  },
  async listRelated(ctx, id) {
    const doc = await findLibraryEvidenceRecord(getDb(), ctx, id);
    const rows = doc.links.flatMap(({ role, subject }) =>
      subject
        ? [{ type: subject.type, id: subject.id, label: subject.label, title: subject.title, href: subject.href, classification: subject.classification, relationship: `Supports it as ${words(role).toLowerCase()}` }]
        : [],
    );
    return { rows, hidden: doc.links.length - rows.length };
  },
  activity: (ctx, id, take) => listEvidenceActivity(ctx, id, take),
};
