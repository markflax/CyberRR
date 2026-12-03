-- G6: policy acknowledgement campaigns. A campaign asks the people in an audience to acknowledge one
-- published policy version by a due date; each acknowledgement is recorded once and kept.

-- CreateTable
CREATE TABLE "PolicyAcknowledgementCampaign" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "audienceRoles" "RoleKey"[],
    "message" TEXT,
    "dueOn" DATE NOT NULL,
    "launchedById" TEXT NOT NULL,
    "launchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(6),
    "closedById" TEXT,
    "closeReason" TEXT,
    "rowVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PolicyAcknowledgementCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyAcknowledgement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMPTZ(6),

    CONSTRAINT "PolicyAcknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PolicyAcknowledgementCampaign_organizationId_policyVersionI_idx" ON "PolicyAcknowledgementCampaign"("organizationId", "policyVersionId");

-- CreateIndex
CREATE INDEX "PolicyAcknowledgement_organizationId_userId_acknowledgedAt_idx" ON "PolicyAcknowledgement"("organizationId", "userId", "acknowledgedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyAcknowledgement_campaignId_userId_key" ON "PolicyAcknowledgement"("campaignId", "userId");

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgementCampaign" ADD CONSTRAINT "PolicyAcknowledgementCampaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgementCampaign" ADD CONSTRAINT "PolicyAcknowledgementCampaign_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgementCampaign" ADD CONSTRAINT "PolicyAcknowledgementCampaign_launchedById_fkey" FOREIGN KEY ("launchedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgementCampaign" ADD CONSTRAINT "PolicyAcknowledgementCampaign_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgement" ADD CONSTRAINT "PolicyAcknowledgement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgement" ADD CONSTRAINT "PolicyAcknowledgement_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PolicyAcknowledgementCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAcknowledgement" ADD CONSTRAINT "PolicyAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A closed campaign says who closed it and why.
ALTER TABLE "PolicyAcknowledgementCampaign" ADD CONSTRAINT "PolicyAcknowledgementCampaign_closure_recorded"
  CHECK (
    (("closedAt" IS NULL) = ("closedById" IS NULL))
    AND ("closedAt" IS NULL OR length(btrim(coalesce("closeReason", ''))) BETWEEN 10 AND 2000)
    AND ("message" IS NULL OR length("message") <= 2000)
  );

-- A campaign is launched on a published version of its organization, open; afterwards it can only
-- be closed, once.
CREATE OR REPLACE FUNCTION policy_acknowledgement_campaign_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "PolicyVersion" WHERE "id" = NEW."policyVersionId" AND "organizationId" = NEW."organizationId" AND "status" = 'PUBLISHED')
       OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."launchedById" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A campaign is launched on a published policy version of its organization.';
    END IF;
    IF NEW."closedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A campaign is launched open.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."closedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A closed campaign cannot change.';
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."policyVersionId" IS DISTINCT FROM OLD."policyVersionId"
     OR NEW."audienceRoles" IS DISTINCT FROM OLD."audienceRoles"
     OR NEW."message" IS DISTINCT FROM OLD."message"
     OR NEW."dueOn" IS DISTINCT FROM OLD."dueOn"
     OR NEW."launchedById" IS DISTINCT FROM OLD."launchedById"
     OR NEW."launchedAt" IS DISTINCT FROM OLD."launchedAt" THEN
    RAISE EXCEPTION 'A campaign can only be closed, not changed.';
  END IF;
  IF NEW."closedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" WHERE "id" = NEW."closedById" AND "organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'A campaign is closed by a person of its organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_acknowledgement_campaign_integrity
  BEFORE INSERT OR UPDATE ON "PolicyAcknowledgementCampaign"
  FOR EACH ROW EXECUTE FUNCTION policy_acknowledgement_campaign_integrity();

-- A person is asked while the campaign is open and acknowledges once, while it is still open. An
-- acknowledgement is never withdrawn or re-dated.
CREATE OR REPLACE FUNCTION policy_acknowledgement_integrity() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "PolicyAcknowledgementCampaign" WHERE "id" = NEW."campaignId" AND "organizationId" = NEW."organizationId" AND "closedAt" IS NULL)
       OR NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "organizationId" = NEW."organizationId") THEN
      RAISE EXCEPTION 'A person of the organization is asked by an open campaign.';
    END IF;
    IF NEW."acknowledgedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'An acknowledgement is recorded by the person, after they are asked.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."campaignId" IS DISTINCT FROM OLD."campaignId"
     OR NEW."userId" IS DISTINCT FROM OLD."userId"
     OR NEW."assignedAt" IS DISTINCT FROM OLD."assignedAt" THEN
    RAISE EXCEPTION 'An acknowledgement stays with its person and campaign.';
  END IF;
  IF OLD."acknowledgedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An acknowledgement is recorded once.';
  END IF;
  IF NEW."acknowledgedAt" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "PolicyAcknowledgementCampaign" WHERE "id" = NEW."campaignId" AND "closedAt" IS NULL) THEN
    RAISE EXCEPTION 'A closed campaign takes no more acknowledgements.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER policy_acknowledgement_integrity
  BEFORE INSERT OR UPDATE ON "PolicyAcknowledgement"
  FOR EACH ROW EXECUTE FUNCTION policy_acknowledgement_integrity();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crip_app') THEN
    REVOKE DELETE, TRUNCATE ON "PolicyAcknowledgementCampaign" FROM crip_app;
    REVOKE DELETE, TRUNCATE ON "PolicyAcknowledgement" FROM crip_app;
  END IF;
END
$$;
