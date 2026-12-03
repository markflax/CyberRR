-- G3 organization context and inventory: enum types and identifier counters. Enum values only; no
-- data is touched. New enum values cannot be used in the transaction that adds them, so they are
-- added here, before 20261207000100_inventory uses them.

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('APPLICATION', 'SYSTEM', 'INFRASTRUCTURE', 'CLOUD_RESOURCE', 'DATA_STORE', 'ENDPOINT_GROUP', 'OTHER');

-- CreateEnum
CREATE TYPE "InventoryStatus" AS ENUM ('ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "ProcessCriticality" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('VERIFIED', 'UNVERIFIED', 'SIMULATED', 'AI_DRAFT');

-- AlterEnum: identifiers AST-YYYY-NNNN and BPR-YYYY-NNNN.
ALTER TYPE "CounterKind" ADD VALUE 'ASSET';
ALTER TYPE "CounterKind" ADD VALUE 'BUSINESS_PROCESS';
