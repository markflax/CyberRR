-- Exception management, phase 2 (docs/EXCEPTION_MANAGEMENT.md).
-- New enum values sit in their own migration: PostgreSQL does not allow a value added by
-- ALTER TYPE ... ADD VALUE to be used in the same transaction.

-- Emergency path: emergency approval in place of the normal steps, then a mandatory retrospective review.
ALTER TYPE "ExceptionApprovalStepKind" ADD VALUE 'EMERGENCY_APPROVAL';
ALTER TYPE "ExceptionApprovalStepKind" ADD VALUE 'RETROSPECTIVE_REVIEW';
