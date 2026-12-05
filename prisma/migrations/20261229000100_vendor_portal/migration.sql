-- G26: Vendor respondent portal (ADR-048).

ALTER TABLE "EngagementAssessmentResponse"
  ADD COLUMN "responseSource" "EngagementResponseSource" NOT NULL DEFAULT 'INTERNAL';

CREATE TABLE "VendorPortalInvitation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "engagementAssessmentId" TEXT NOT NULL,
    "inviteeEmail" TEXT NOT NULL,
    "inviteeName" TEXT,
    "respondentUserId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "status" "VendorPortalInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "submittedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "revokedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "VendorPortalInvitation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorPortalFollowUp" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "VendorPortalFollowUpStatus" NOT NULL DEFAULT 'OPEN',
    "responseNote" TEXT,
    "respondedAt" TIMESTAMPTZ(6),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rowVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "VendorPortalFollowUp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorPortalInvitation_organizationId_tokenHash_key" ON "VendorPortalInvitation"("organizationId", "tokenHash");
CREATE INDEX "VendorPortalInvitation_organizationId_vendorId_idx" ON "VendorPortalInvitation"("organizationId", "vendorId");
CREATE INDEX "VendorPortalInvitation_organizationId_engagementAssessmentId_idx" ON "VendorPortalInvitation"("organizationId", "engagementAssessmentId");
CREATE INDEX "VendorPortalInvitation_respondentUserId_idx" ON "VendorPortalInvitation"("respondentUserId");
CREATE INDEX "VendorPortalFollowUp_organizationId_invitationId_idx" ON "VendorPortalFollowUp"("organizationId", "invitationId");

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_engagementAssessmentId_fkey" FOREIGN KEY ("engagementAssessmentId") REFERENCES "EngagementAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_respondentUserId_fkey" FOREIGN KEY ("respondentUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorPortalFollowUp" ADD CONSTRAINT "VendorPortalFollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPortalFollowUp" ADD CONSTRAINT "VendorPortalFollowUp_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "VendorPortalInvitation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorPortalFollowUp" ADD CONSTRAINT "VendorPortalFollowUp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_invitee_email_not_blank"
  CHECK (length(btrim("inviteeEmail")) BETWEEN 3 AND 254);

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_token_hash_format"
  CHECK ("tokenHash" ~ '^[a-f0-9]{64}$');

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_expires_after_created"
  CHECK ("expiresAt" > "createdAt");

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_revocation_recorded"
  CHECK (
    ("revokedAt" IS NULL AND "revokedById" IS NULL AND "status" <> 'REVOKED')
    OR ("revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL AND "status" = 'REVOKED')
  );

ALTER TABLE "VendorPortalInvitation" ADD CONSTRAINT "VendorPortalInvitation_acceptance_recorded"
  CHECK (
    ("acceptedAt" IS NULL AND "respondentUserId" IS NULL)
    OR ("acceptedAt" IS NOT NULL AND "respondentUserId" IS NOT NULL)
  );

ALTER TABLE "VendorPortalFollowUp" ADD CONSTRAINT "VendorPortalFollowUp_message_not_blank"
  CHECK (length(btrim("message")) BETWEEN 10 AND 2000);

ALTER TABLE "VendorPortalFollowUp" ADD CONSTRAINT "VendorPortalFollowUp_response_when_answered"
  CHECK (
    ("status" = 'OPEN' AND "responseNote" IS NULL AND "respondedAt" IS NULL)
    OR ("status" = 'ANSWERED' AND "responseNote" IS NOT NULL AND length(btrim("responseNote")) BETWEEN 10 AND 2000 AND "respondedAt" IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION vendor_portal_invitation_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."id" = NEW."vendorId" AND v."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Invitation vendor belongs to the organization.';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM "EngagementAssessment" e
       WHERE e."id" = NEW."engagementAssessmentId" AND e."organizationId" = NEW."organizationId" AND e."vendorId" = NEW."vendorId") THEN
    RAISE EXCEPTION 'Invitation assessment belongs to the vendor and organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Invitation creator belongs to the organization.';
  END IF;
  IF NEW."respondentUserId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."respondentUserId" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Respondent belongs to the organization.';
  END IF;
  IF NEW."revokedById" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "User" u WHERE u."id" = NEW."revokedById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Revoker belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_portal_invitation_integrity
  BEFORE INSERT OR UPDATE ON "VendorPortalInvitation"
  FOR EACH ROW EXECUTE FUNCTION vendor_portal_invitation_integrity();

CREATE OR REPLACE FUNCTION vendor_portal_follow_up_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM "VendorPortalInvitation" i
       WHERE i."id" = NEW."invitationId" AND i."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Follow-up belongs to the invitation organization.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = NEW."createdById" AND u."organizationId" = NEW."organizationId") THEN
    RAISE EXCEPTION 'Follow-up creator belongs to the organization.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_portal_follow_up_integrity
  BEFORE INSERT OR UPDATE ON "VendorPortalFollowUp"
  FOR EACH ROW EXECUTE FUNCTION vendor_portal_follow_up_integrity();

REVOKE DELETE ON "VendorPortalInvitation" FROM crip_app;
REVOKE DELETE ON "VendorPortalFollowUp" FROM crip_app;