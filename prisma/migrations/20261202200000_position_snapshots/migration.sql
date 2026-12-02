-- Point-in-time position snapshots (backlog item 7).

-- CreateTable
CREATE TABLE "PositionSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "capturedAt" TIMESTAMPTZ(6) NOT NULL,
    "capturedById" TEXT NOT NULL,
    "metricsVersion" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "riskCount" INTEGER NOT NULL,

    CONSTRAINT "PositionSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionSnapshotRisk" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "riskNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL,
    "lifecycleStatus" "LifecycleStatus" NOT NULL,
    "residualScore" INTEGER,
    "residualRating" "RiskRating",
    "appetiteStatus" "AppetiteStatus" NOT NULL,
    "treatmentStrategy" "TreatmentStrategy",

    CONSTRAINT "PositionSnapshotRisk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PositionSnapshot_organizationId_capturedAt_idx" ON "PositionSnapshot"("organizationId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PositionSnapshot_organizationId_label_key" ON "PositionSnapshot"("organizationId", "label");

-- CreateIndex
CREATE INDEX "PositionSnapshotRisk_organizationId_idx" ON "PositionSnapshotRisk"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PositionSnapshotRisk_snapshotId_riskNumber_key" ON "PositionSnapshotRisk"("snapshotId", "riskNumber");

-- AddForeignKey
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_capturedById_fkey" FOREIGN KEY ("capturedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionSnapshotRisk" ADD CONSTRAINT "PositionSnapshotRisk_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionSnapshotRisk" ADD CONSTRAINT "PositionSnapshotRisk_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "PositionSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A snapshot records what the register showed at capture. It is not recalculated.
ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_risk_count_non_negative"
  CHECK ("riskCount" >= 0);

ALTER TABLE "PositionSnapshot" ADD CONSTRAINT "PositionSnapshot_label_not_blank"
  CHECK (length(btrim("label")) > 0);

-- Captured snapshots are append-only for the runtime role where that role exists.
-- No trigger is used, so the migration role can still remove demo data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "PositionSnapshot" FROM crip_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "PositionSnapshotRisk" FROM crip_app;
  END IF;
END
$$;
