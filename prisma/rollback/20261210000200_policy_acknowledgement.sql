-- Rollback for G6, policy acknowledgement (migration 20261210000200_policy_acknowledgement). Run as
-- crip_migrator, and only after a backup: it deletes every acknowledgement campaign and every
-- recorded acknowledgement, which cannot be recovered from the database. Their audit events are
-- kept. Then remove the row from "_prisma_migrations".

BEGIN;

DROP TRIGGER IF EXISTS policy_acknowledgement_integrity ON "PolicyAcknowledgement";
DROP FUNCTION IF EXISTS policy_acknowledgement_integrity();
DROP TRIGGER IF EXISTS policy_acknowledgement_campaign_integrity ON "PolicyAcknowledgementCampaign";
DROP FUNCTION IF EXISTS policy_acknowledgement_campaign_integrity();

DROP TABLE IF EXISTS "PolicyAcknowledgement";
DROP TABLE IF EXISTS "PolicyAcknowledgementCampaign";

COMMIT;
