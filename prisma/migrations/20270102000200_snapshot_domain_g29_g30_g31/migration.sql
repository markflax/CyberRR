-- G31 follow-up (ADR-053): after G31 board migrations, reaffirm G29 frameworkCompliance and G30 auditEngagement
-- in ReportSnapshotSection.domainKey. G31 board packs compose from an existing snapshot and do not add a domain.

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