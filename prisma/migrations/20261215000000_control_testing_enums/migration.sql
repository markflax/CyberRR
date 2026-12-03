-- G12 control testing (ADR-033): enum types and values. Separate from the tables because a new enum
-- value must be committed before it is used. Not rolled back: PostgreSQL cannot drop an enum value.

-- CreateEnum
CREATE TYPE "ControlTestStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'REVIEWED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeficiencyClassification" AS ENUM ('DEFICIENCY', 'SIGNIFICANT_DEFICIENCY', 'MATERIAL_WEAKNESS');

-- AlterEnum
ALTER TYPE "CounterKind" ADD VALUE 'CONTROL_TEST';

