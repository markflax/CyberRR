REVOKE UPDATE, DELETE, TRUNCATE ON "AuditFindingDetail" FROM crip_app;
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditorAccessScopeEntry" FROM crip_app;
GRANT UPDATE ON "AuditFindingDetail" TO crip_app;
GRANT UPDATE ON "AuditorAccessScopeEntry" TO crip_app;

DELETE FROM "ReportSnapshotSection" WHERE "domainKey" = 'auditEngagement';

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