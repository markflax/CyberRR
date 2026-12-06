-- G30 follow-up: G29 snapshot domain migration (20261231100000) replaced the CHECK without auditEngagement.
-- Restore both frameworkCompliance (G29) and auditEngagement (G30) in one constraint.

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