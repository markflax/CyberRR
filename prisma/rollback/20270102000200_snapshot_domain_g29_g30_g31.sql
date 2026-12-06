-- Rollback restores the domain CHECK as of migration 20261231110100_snapshot_domain_audit_engagement (G30 follow-up).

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
    'frameworkCompliance',
    'quant',
    'auditEngagement'
  ));