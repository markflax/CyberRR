-- Rollback G32 enums. Drops report-builder tables first if present.

DROP TYPE IF EXISTS "ReportRunStatus";
DROP TYPE IF EXISTS "ReportScheduleFrequency";

-- CounterKind values cannot be removed in PostgreSQL without recreating the enum.