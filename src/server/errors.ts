export type ErrorCode = "FORBIDDEN" | "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "WORKFLOW" | "UNAUTHENTICATED";

export interface FieldIssue {
  path: string;
  message: string;
}

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly issues: FieldIssue[] = [],
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const forbidden = (message = "You are not authorized to perform this action.") =>
  new AppError("FORBIDDEN", message);

/** Used for missing records and for records outside the caller's organization or clearance, so existence is not disclosed. */
export const notFound = (what = "Record") => new AppError("NOT_FOUND", `${what} was not found.`);

export const validation = (message: string, issues: FieldIssue[] = []) => new AppError("VALIDATION", message, issues);

export const conflict = (message: string) => new AppError("CONFLICT", message);

export const workflow = (message: string, issues: FieldIssue[] = []) => new AppError("WORKFLOW", message, issues);

export const HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  CONFLICT: 409,
  WORKFLOW: 409,
};
