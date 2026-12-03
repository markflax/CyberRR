-- G5 workflow engine and Policy Library: enum types and values only; no data is touched. New enum
-- values cannot be used in the transaction that adds them, so they are added here, before
-- 20261209000100_workflow_engine and 20261209000200_policy_library use them.

-- CreateEnum
CREATE TYPE "WorkflowRecordType" AS ENUM ('POLICY_VERSION');

-- CreateEnum
CREATE TYPE "WorkflowInstanceStatus" AS ENUM ('IN_PROGRESS', 'APPROVED', 'RETURNED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApprovalStepStatus" AS ENUM ('WAITING', 'PENDING', 'APPROVED', 'RETURNED', 'INVALIDATED');

-- CreateEnum
CREATE TYPE "ApprovalDecisionKind" AS ENUM ('APPROVE', 'RETURN');

-- CreateEnum
CREATE TYPE "PolicyDocumentType" AS ENUM ('POLICY', 'STANDARD', 'PROCEDURE', 'GUIDELINE', 'TECHNICAL_BASELINE');

-- CreateEnum
CREATE TYPE "PolicyVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'SUPERSEDED');

-- AlterEnum: identifiers POL-YYYY-NNNN.
ALTER TYPE "CounterKind" ADD VALUE 'POLICY';

-- AlterEnum: evidence attached to a policy version.
ALTER TYPE "EvidenceSubjectType" ADD VALUE 'POLICY_VERSION';
