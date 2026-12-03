-- G4 shared evidence library: enum types and values only; no data is touched. New enum values
-- cannot be used in the transaction that adds them, so they are added here, before
-- 20261208000100_evidence_catalog uses them.

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('POLICY_OR_STANDARD', 'PROCEDURE', 'CONFIGURATION', 'SCREENSHOT', 'REPORT', 'LOG_EXTRACT', 'TICKET_OR_RECORD', 'ATTESTATION', 'CERTIFICATION', 'TEST_RESULT', 'CONTRACT', 'OTHER');

-- CreateEnum
CREATE TYPE "EvidenceCollectionMethod" AS ENUM ('MANUAL_UPLOAD', 'SYSTEM_EXPORT', 'AUTOMATED_COLLECTION', 'ATTESTATION', 'OBSERVATION', 'INTERVIEW');

-- CreateEnum
CREATE TYPE "EvidenceReviewStatus" AS ENUM ('ACCEPTED', 'REJECTED');

-- AlterEnum: identifiers EVD-YYYY-NNNN.
ALTER TYPE "CounterKind" ADD VALUE 'EVIDENCE';

-- AlterEnum: evidence subjects for library controls and for a control as assessed in a risk assessment.
ALTER TYPE "EvidenceSubjectType" ADD VALUE 'CONTROL';
ALTER TYPE "EvidenceSubjectType" ADD VALUE 'ASSESSMENT_CONTROL';
