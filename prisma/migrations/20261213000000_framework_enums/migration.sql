-- G10 framework library, mapping and obligations: enum types and values only; no data is touched.
-- CONTROL_MAPPING cannot be used in the transaction that adds it, so it is added here, before
-- 20261213000100_frameworks uses it.

-- CreateEnum
CREATE TYPE "FrameworkKind" AS ENUM ('FRAMEWORK', 'REGULATION', 'CONTRACTUAL', 'INTERNAL');

-- CreateEnum
CREATE TYPE "FrameworkLicence" AS ENUM ('PUBLIC_DOMAIN', 'OPEN_WITH_ATTRIBUTION', 'CUSTOMER_LICENSED', 'IDENTIFIERS_ONLY');

-- CreateEnum
CREATE TYPE "FrameworkContentScope" AS ENUM ('FULL_TEXT', 'TITLES_ONLY', 'IDENTIFIERS_ONLY');

-- CreateEnum
CREATE TYPE "FrameworkImportFormat" AS ENUM ('BUILT_IN', 'OSCAL', 'JSON', 'CSV');

-- CreateEnum
CREATE TYPE "FrameworkApplicabilityStatus" AS ENUM ('APPLICABLE', 'NOT_APPLICABLE', 'UNDER_REVIEW');

-- CreateEnum
CREATE TYPE "RequirementSuccessionRelation" AS ENUM ('UNCHANGED', 'CHANGED', 'REPLACED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "MappingCoverage" AS ENUM ('FULL', 'PARTIAL', 'SUPPORTING', 'NONE', 'NOT_APPLICABLE', 'PENDING_VALIDATION');

-- CreateEnum
CREATE TYPE "MappingStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "ObligationType" AS ENUM ('NOTIFICATION', 'DISCLOSURE', 'RECORD_KEEPING', 'SAFEGUARD', 'GOVERNANCE', 'ASSESSMENT', 'RIGHTS_REQUEST');

-- CreateEnum
CREATE TYPE "DeadlineKind" AS ENUM ('EVENT_DRIVEN', 'RECURRING', 'FIXED_DATE', 'RETENTION');

-- CreateEnum
CREATE TYPE "DeadlinePeriodUnit" AS ENUM ('HOURS', 'DAYS', 'BUSINESS_DAYS', 'MONTHS', 'YEARS');

-- AlterEnum
ALTER TYPE "WorkflowRecordType" ADD VALUE 'CONTROL_MAPPING';
