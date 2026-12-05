-- G27: reporting snapshots (ADR-049).

CREATE TYPE "ReportSnapshotCaptureKind" AS ENUM ('ON_DEMAND', 'SCHEDULED');
CREATE TYPE "ReportSnapshotPeriod" AS ENUM ('AD_HOC', 'MONTHLY', 'QUARTERLY', 'YEARLY');