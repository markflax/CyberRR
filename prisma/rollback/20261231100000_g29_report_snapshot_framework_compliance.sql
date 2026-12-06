DELETE FROM "ReportSnapshotSection" WHERE "domainKey" = 'frameworkCompliance';

ALTER TABLE "ReportSnapshotSection" DROP CONSTRAINT "ReportSnapshotSection_domain_key_known";

ALTER TABLE "ReportSnapshotSection" ADD CONSTRAINT "ReportSnapshotSection_domain_key_known"
  CHECK ("domainKey" IN (
    'risk',
    'exception',
    'engagement',
    'remediation',
    'finding',
    'vendor',
    'controltest',
    'deficiency',
    'obligation',
    'quant'
  ));