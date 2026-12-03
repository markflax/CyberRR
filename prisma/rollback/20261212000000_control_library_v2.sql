-- Rollback for G9, control library v2 (migration 20261212000000_control_library_v2). Run as
-- crip_migrator, and only after a backup: it deletes every control applicability row and every
-- control compensation, and the G9 fields of every control (domain, category, type, operator,
-- business owner, key control and SOX designations, frequencies, implementation description,
-- maturity, evidence requirements, creator, last change and row version), which cannot be
-- recovered except from the audit history. Controls themselves, their identifiers, names,
-- descriptions, objectives, owners, nature, automation and implementation status are kept, with
-- every link to risks, assessments, exceptions, evidence and policies. Then remove the row from
-- "_prisma_migrations".

BEGIN;

DROP TRIGGER IF EXISTS control_compensation_same_organization ON "ControlCompensation";
DROP FUNCTION IF EXISTS control_compensation_same_organization();
DROP TRIGGER IF EXISTS control_applicability_same_organization ON "ControlApplicability";
DROP FUNCTION IF EXISTS control_applicability_same_organization();
DROP TRIGGER IF EXISTS control_integrity ON "Control";
DROP FUNCTION IF EXISTS control_integrity();

DROP TABLE IF EXISTS "ControlCompensation";
DROP TABLE IF EXISTS "ControlApplicability";

DROP INDEX IF EXISTS "Control_organizationId_domain_idx";
ALTER TABLE "Control" DROP CONSTRAINT IF EXISTS "Control_operatorId_fkey";
ALTER TABLE "Control" DROP CONSTRAINT IF EXISTS "Control_businessOwnerId_fkey";
ALTER TABLE "Control" DROP CONSTRAINT IF EXISTS "Control_createdById_fkey";
ALTER TABLE "Control"
  DROP COLUMN IF EXISTS "domain",
  DROP COLUMN IF EXISTS "category",
  DROP COLUMN IF EXISTS "controlType",
  DROP COLUMN IF EXISTS "operatorId",
  DROP COLUMN IF EXISTS "businessOwnerId",
  DROP COLUMN IF EXISTS "keyControl",
  DROP COLUMN IF EXISTS "soxRelevant",
  DROP COLUMN IF EXISTS "frequency",
  DROP COLUMN IF EXISTS "testingFrequency",
  DROP COLUMN IF EXISTS "implementationDescription",
  DROP COLUMN IF EXISTS "maturity",
  DROP COLUMN IF EXISTS "evidenceRequirements",
  DROP COLUMN IF EXISTS "createdById",
  DROP COLUMN IF EXISTS "updatedAt",
  DROP COLUMN IF EXISTS "rowVersion";

DROP TYPE IF EXISTS "ControlScopeType";
DROP TYPE IF EXISTS "ControlMaturity";
DROP TYPE IF EXISTS "ControlFrequency";
DROP TYPE IF EXISTS "ControlType";
DROP TYPE IF EXISTS "ControlDomain";

COMMIT;
