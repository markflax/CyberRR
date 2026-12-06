-- G31: board reporting records (ADR-052). Enum values only.

ALTER TYPE "CounterKind" ADD VALUE IF NOT EXISTS 'BOARD_RECORD';

ALTER TYPE "WorkflowRecordType" ADD VALUE IF NOT EXISTS 'BOARD_RECORD';

CREATE TYPE "BoardRecordStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED');