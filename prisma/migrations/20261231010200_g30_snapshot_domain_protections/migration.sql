-- G30: reporting snapshot domain for auditEngagement; append-only privileges for audit detail tables.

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
    'quant',
    'auditEngagement'
  ));

REVOKE UPDATE, DELETE, TRUNCATE ON "AuditFindingDetail" FROM crip_app;
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditorAccessScopeEntry" FROM crip_app;