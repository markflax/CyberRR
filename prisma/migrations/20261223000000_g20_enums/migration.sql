-- G20: integration framework enums (ADR-041).

CREATE TYPE "IntegrationHealthStatus" AS ENUM ('HEALTHY', 'DEGRADED', 'FAILED', 'UNKNOWN', 'DISABLED');

CREATE TYPE "IntegrationSyncStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

CREATE TYPE "ThreatVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'DISPUTED');