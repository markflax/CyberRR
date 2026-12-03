-- G15 assessment records (ADR-036): the lifecycle, assignment and evidence request enums, the ASM-
-- identifier counter, and the ASSESSMENT workflow record type and evidence subject. Separate from
-- the tables because a new enum value must be committed before it is used. Not rolled back:
-- PostgreSQL cannot drop an enum value.

-- CreateEnum
CREATE TYPE "AssessmentRecordStatus" AS ENUM ('DRAFT', 'ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REMEDIATION_REQUIRED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssessmentAssignmentStatus" AS ENUM ('ACTIVE', 'DELEGATED', 'REVOKED');

-- CreateEnum
CREATE TYPE "AssessmentEvidenceRequestStatus" AS ENUM ('OPEN', 'PROVIDED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "CounterKind" ADD VALUE 'ASSESSMENT';

-- AlterEnum
ALTER TYPE "EvidenceSubjectType" ADD VALUE 'ASSESSMENT';

-- AlterEnum
ALTER TYPE "WorkflowRecordType" ADD VALUE 'ASSESSMENT';
