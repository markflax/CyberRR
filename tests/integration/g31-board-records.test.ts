import { describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { captureReportSnapshot } from "@/server/domains/reporting/service";
import {
  createBoardRecord,
  decideBoardStep,
  getBoardRecord,
  listBoardRecords,
  submitBoardRecord,
  updateBoardRecordDraft,
} from "@/server/domains/board/service";
import { boardContentSha256 } from "@/server/domains/board/rules";
import { createTestOrg } from "./helpers";

async function expectError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe("G31 board records", () => {
  it("hides draft records from board viewers and refuses mutation after publish", async () => {
    const org = await createTestOrg("G31 Board Org");
    const manager = await org.user("crm", ["CYBER_RISK_MANAGER"]);
    const ciso = await org.user("ciso", ["CISO"]);
    const executive = await org.user("exec", ["EXECUTIVE"]);
    const board = await org.user("board", ["BOARD_VIEWER"]);

    const snap = await captureReportSnapshot(manager, { label: "G31 board snap", period: "AD_HOC" });
    const created = await createBoardRecord(manager, { title: "December board pack", reportSnapshotId: snap.id });
    await updateBoardRecordDraft(manager, created.boardNumber, {
      rowVersion: 1,
      managementActions: "Continue zero-trust rollout.",
      decisionsRequiringAttention: "Approve budget for logging uplift.",
    });
    const draftView = await getBoardRecord(manager, created.boardNumber);
    const sha = boardContentSha256(draftView.preview!);
    await submitBoardRecord(manager, created.boardNumber, { rowVersion: 2, contentSha256: sha });

    const listHidden = await listBoardRecords(board);
    expect(listHidden.records).toHaveLength(0);

    await expectError(getBoardRecord(board, created.boardNumber), "NOT_FOUND");

    const cisoView = await getBoardRecord(ciso, created.boardNumber);
    const step1 = cisoView.workflow!.steps.find((s) => s.status === "PENDING")!;
    await decideBoardStep(ciso, {
      stepId: step1.id,
      recordVersionId: step1.recordVersionId!,
      contentSha256: step1.contentSha256!,
      decision: "APPROVE",
      rationale: "Accurate snapshot and narratives.",
    });

    const execView = await getBoardRecord(executive, created.boardNumber);
    const step2 = execView.workflow!.steps.find((s) => s.status === "PENDING")!;
    await decideBoardStep(executive, {
      stepId: step2.id,
      recordVersionId: step2.recordVersionId!,
      contentSha256: step2.contentSha256!,
      decision: "APPROVE",
      rationale: "Confirmed for the board.",
    });

    const published = await getBoardRecord(board, created.boardNumber);
    expect(published.published).not.toBeNull();
    expect(published.record.status).toBe("PUBLISHED");

    const row = await getDb().boardRecord.findFirstOrThrow({ where: { boardNumber: created.boardNumber } });
    await expect(
      getDb().boardRecord.update({ where: { id: row.id }, data: { title: "tampered" } }),
    ).rejects.toThrow();
    const pub = await getDb().boardRecordPublication.findFirstOrThrow({ where: { boardRecordId: row.id } });
    await expect(getDb().boardRecordPublication.update({ where: { id: pub.id }, data: { version: 99 } })).rejects.toThrow();

    await expectError(
      updateBoardRecordDraft(manager, created.boardNumber, {
        rowVersion: row.rowVersion,
        managementActions: "changed",
        decisionsRequiringAttention: "changed",
      }),
      "CONFLICT",
    );
  });

  it("refuses board preparation without snapshot capture permission", async () => {
    const org = await createTestOrg("G31 Board Refused");
    const board = await org.user("board", ["BOARD_VIEWER"]);
    await expectError(createBoardRecord(board, { title: "Nope", reportSnapshotId: "missing" }), "FORBIDDEN");
  });
});