import type { AppetiteStatus } from "@/generated/prisma/enums";

/**
 * Risk appetite and tolerance evaluation. Pure functions.
 *
 * Appetite is the residual exposure the organization is willing to retain.
 * Tolerance is the acceptable variation above appetite before escalation is mandatory.
 * Both are expressed here as maximum residual scores (Phase 1); capacity, limits and
 * financial thresholds follow in Phase 2.
 *
 * A treatment strategy of Accept never changes the result: an accepted risk that is
 * outside appetite is still reported as outside appetite.
 */

export interface AppetiteStatementDef {
  id: string;
  name: string;
  categoryId: string | null;
  appetiteMaxScore: number;
  toleranceMaxScore: number;
  version: number;
}

export interface AppetiteEvaluation {
  status: AppetiteStatus;
  statement: AppetiteStatementDef | null;
  explanation: string;
}

/** Precedence: a statement for the risk's category overrides the enterprise-wide statement. */
export function selectStatement(
  statements: AppetiteStatementDef[],
  categoryId: string,
): AppetiteStatementDef | null {
  const newest = (list: AppetiteStatementDef[]) => [...list].sort((a, b) => b.version - a.version)[0] ?? null;
  return (
    newest(statements.filter((s) => s.categoryId === categoryId)) ??
    newest(statements.filter((s) => s.categoryId === null))
  );
}

export function evaluateAppetite(
  residualScore: number | null | undefined,
  statement: AppetiteStatementDef | null,
): AppetiteEvaluation {
  if (residualScore == null) {
    return {
      status: "NOT_EVALUATED",
      statement,
      explanation: "Residual risk has not been assessed, so appetite cannot be evaluated. This is not a statement of low risk.",
    };
  }
  if (!statement) {
    return {
      status: "NOT_EVALUATED",
      statement: null,
      explanation: "No approved appetite statement applies to this risk.",
    };
  }
  const basis = `"${statement.name}" v${statement.version} (appetite up to ${statement.appetiteMaxScore}, tolerance up to ${statement.toleranceMaxScore})`;
  if (residualScore <= statement.appetiteMaxScore) {
    return { status: "WITHIN_APPETITE", statement, explanation: `Residual score ${residualScore} is within appetite under ${basis}.` };
  }
  if (residualScore <= statement.toleranceMaxScore) {
    return {
      status: "OUTSIDE_APPETITE",
      statement,
      explanation: `Residual score ${residualScore} exceeds appetite but is within tolerance under ${basis}.`,
    };
  }
  return {
    status: "OUTSIDE_TOLERANCE",
    statement,
    explanation: `Residual score ${residualScore} exceeds tolerance under ${basis}. Escalation is required.`,
  };
}
