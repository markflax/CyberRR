-- G26: Vendor respondent portal enums (ADR-048).

CREATE TYPE "EngagementResponseSource" AS ENUM ('INTERNAL', 'VENDOR_PORTAL');

CREATE TYPE "VendorPortalInvitationStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUBMITTED', 'EXPIRED', 'REVOKED');

CREATE TYPE "VendorPortalFollowUpStatus" AS ENUM ('OPEN', 'ANSWERED');