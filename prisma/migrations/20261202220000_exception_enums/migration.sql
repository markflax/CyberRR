-- Exception management, phase 1 (docs/EXCEPTION_MANAGEMENT.md).
-- New enum values sit in their own migration: PostgreSQL does not allow a value added by
-- ALTER TYPE ... ADD VALUE to be used in the same transaction, and the next migration uses both.

-- Exception identifiers EXC-YYYY-NNNNNN.
ALTER TYPE "CounterKind" ADD VALUE 'EXCEPTION';

-- Privacy impact, shared by risk and exception assessments (ADR-018, decision D6).
ALTER TYPE "ImpactDimension" ADD VALUE 'PRIVACY';
