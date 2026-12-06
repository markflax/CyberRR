ALTER TABLE "ReportSnapshotSection" DROP CONSTRAINT "ReportSnapshotSection_domain_key_known";

DELETE FROM "ReportSnapshotSection"
WHERE "domainKey" NOT IN ('risk', 'exception', 'engagement');

ALTER TABLE "ReportSnapshotSection" ADD CONSTRAINT "ReportSnapshotSection_domain_key_known"
  CHECK ("domainKey" IN ('risk', 'exception', 'engagement'));