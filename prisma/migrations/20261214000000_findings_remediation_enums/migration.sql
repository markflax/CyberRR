-- G11 findings and remediation actions: enum types and values only; no data is touched.
-- FINDING, REMEDIATION and PROPOSED cannot be used in the transaction that adds them, so they are
-- added here, before 20261214000100_findings_remediation uses them.

-- CreateEnum
CREATE TYPE "FindingSource" AS ENUM ('ASSESSMENT', 'CONTROL_TEST', 'VENDOR', 'AUDIT', 'MONITORING', 'MANUAL');

-- CreateEnum
CREATE TYPE "FindingKind" AS ENUM ('FINDING', 'DEFICIENCY');

-- CreateEnum
CREATE TYPE "FindingSeverity" AS ENUM ('LOW', 'MODERATE', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('OPEN', 'IN_REMEDIATION', 'CLOSED');

-- CreateEnum
CREATE TYPE "FindingLinkTarget" AS ENUM ('RISK', 'CONTROL', 'EXCEPTION', 'ASSET');

-- CreateEnum
CREATE TYPE "FindingLinkRelation" AS ENUM ('RELATED', 'PROPOSED_RISK');

-- CreateEnum
CREATE TYPE "RemediationStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED_SELF_REPORTED', 'VALIDATED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "CounterKind" ADD VALUE 'FINDING';
ALTER TYPE "CounterKind" ADD VALUE 'REMEDIATION';

-- AlterEnum
ALTER TYPE "ExceptionRiskRelationship" ADD VALUE 'PROPOSED';
