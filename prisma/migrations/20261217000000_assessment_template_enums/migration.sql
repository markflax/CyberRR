-- G14 assessment templates (ADR-035): enum types, the TPL- identifier counter and the workflow
-- record type. Separate from the tables because a new enum value must be committed before it is
-- used. Not rolled back: PostgreSQL cannot drop an enum value.

-- CreateEnum
CREATE TYPE "AssessmentType" AS ENUM ('ENTERPRISE_CYBERSECURITY', 'BUSINESS_APPLICATION', 'CLOUD_SECURITY', 'INFRASTRUCTURE', 'DATA_PRIVACY', 'AI_ML', 'THIRD_PARTY', 'BUSINESS_CONTINUITY', 'RANSOMWARE_READINESS', 'IDENTITY_ACCESS', 'DATA_PROTECTION', 'MERGERS_ACQUISITIONS', 'REGULATORY_COMPLIANCE', 'SECURITY_ARCHITECTURE', 'NEW_TECHNOLOGY', 'VULNERABILITY', 'CROWN_JEWEL', 'PROJECT_SECURITY', 'THREAT_SCENARIO', 'CONTROL_EFFECTIVENESS', 'OTHER');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TemplateVersionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('YES_NO', 'SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'FREE_TEXT', 'NUMERIC', 'PERCENTAGE', 'DATE', 'FILE_ATTACHMENT', 'EVIDENCE_REQUIREMENT');

-- CreateEnum
CREATE TYPE "QuestionRuleKind" AS ENUM ('SHOW_WHEN', 'REQUIRE_WHEN');

-- AlterEnum
ALTER TYPE "CounterKind" ADD VALUE 'TEMPLATE';

-- AlterEnum
ALTER TYPE "WorkflowRecordType" ADD VALUE 'TEMPLATE_VERSION';
