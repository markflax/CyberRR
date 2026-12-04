DROP TRIGGER IF EXISTS assessment_factor_rating_integrity ON "AssessmentFactorRating";
DROP FUNCTION IF EXISTS assessment_factor_rating_integrity();

DROP INDEX IF EXISTS "RiskScoringModelSelection_one_pending_per_org";
DROP INDEX IF EXISTS "FindingRuleDefaultVersion_one_pending_per_org";
DROP INDEX IF EXISTS "FindingRuleDefaultVersion_one_active_per_org";
DROP INDEX IF EXISTS "PrioritizationRuleVersion_one_pending_per_org";
DROP INDEX IF EXISTS "PrioritizationRuleVersion_one_active_per_org";

ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_rejection_recorded";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_approval_segregation_of_duties";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_rejection_recorded";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_approval_segregation_of_duties";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_active_matches_status";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_rejection_recorded";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_approval_segregation_of_duties";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_active_matches_status";
ALTER TABLE "AssessmentFactorRating" DROP CONSTRAINT IF EXISTS "AssessmentFactorRating_exactly_one_parent";
ALTER TABLE "AssessmentFactorRating" DROP CONSTRAINT IF EXISTS "AssessmentFactorRating_level_range";

ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_rejectedById_fkey";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_approvedById_fkey";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_createdById_fkey";
ALTER TABLE "FindingRuleDefaultVersion" DROP CONSTRAINT IF EXISTS "FindingRuleDefaultVersion_organizationId_fkey";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_rejectedById_fkey";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_approvedById_fkey";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_createdById_fkey";
ALTER TABLE "PrioritizationRuleVersion" DROP CONSTRAINT IF EXISTS "PrioritizationRuleVersion_organizationId_fkey";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_rejectedById_fkey";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_approvedById_fkey";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_createdById_fkey";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_scoringModelId_fkey";
ALTER TABLE "RiskScoringModelSelection" DROP CONSTRAINT IF EXISTS "RiskScoringModelSelection_organizationId_fkey";
ALTER TABLE "AssessmentFactorRating" DROP CONSTRAINT IF EXISTS "AssessmentFactorRating_engagementAssessmentId_fkey";
ALTER TABLE "AssessmentFactorRating" DROP CONSTRAINT IF EXISTS "AssessmentFactorRating_riskAssessmentId_fkey";
ALTER TABLE "AssessmentFactorRating" DROP CONSTRAINT IF EXISTS "AssessmentFactorRating_organizationId_fkey";
ALTER TABLE "Risk" DROP CONSTRAINT IF EXISTS "Risk_prioritizationRuleVersionId_fkey";
ALTER TABLE "Organization" DROP CONSTRAINT IF EXISTS "Organization_activeRiskScoringModelId_fkey";

DROP TABLE IF EXISTS "FindingRuleDefaultVersion";
DROP TABLE IF EXISTS "PrioritizationRuleVersion";
DROP TABLE IF EXISTS "RiskScoringModelSelection";
DROP TABLE IF EXISTS "AssessmentFactorRating";

ALTER TABLE "Risk" DROP COLUMN IF EXISTS "riskTrend",
  DROP COLUMN IF EXISTS "prioritizationRuleVersionId",
  DROP COLUMN IF EXISTS "treatmentPriorityExplanation",
  DROP COLUMN IF EXISTS "treatmentPriorityScore",
  DROP COLUMN IF EXISTS "treatmentPriority";

ALTER TABLE "Organization" DROP COLUMN IF EXISTS "activeRiskScoringModelId";

ALTER TABLE "ScoringModel" DROP COLUMN IF EXISTS "matrixSize";