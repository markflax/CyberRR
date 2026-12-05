DROP TRIGGER IF EXISTS vendor_portal_follow_up_integrity ON "VendorPortalFollowUp";
DROP FUNCTION IF EXISTS vendor_portal_follow_up_integrity();
DROP TRIGGER IF EXISTS vendor_portal_invitation_integrity ON "VendorPortalInvitation";
DROP FUNCTION IF EXISTS vendor_portal_invitation_integrity();

DROP TABLE IF EXISTS "VendorPortalFollowUp";
DROP TABLE IF EXISTS "VendorPortalInvitation";

ALTER TABLE "EngagementAssessmentResponse" DROP COLUMN IF EXISTS "responseSource";