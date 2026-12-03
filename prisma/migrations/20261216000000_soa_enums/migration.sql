-- G13 Statement of Applicability (ADR-034): enum types and the workflow record type. Separate from
-- the tables because a new enum value must be committed before it is used. Not rolled back:
-- PostgreSQL cannot drop an enum value.

-- CreateEnum
CREATE TYPE "SoaStatus" AS ENUM ('DRAFT', 'IN_REVIEW');

-- CreateEnum
CREATE TYPE "SoaApplicability" AS ENUM ('APPLICABLE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "SoaImplementationStatus" AS ENUM ('NOT_IMPLEMENTED', 'PLANNED', 'PARTIALLY_IMPLEMENTED', 'IMPLEMENTED');

-- AlterEnum
ALTER TYPE "WorkflowRecordType" ADD VALUE 'STATEMENT_OF_APPLICABILITY';
