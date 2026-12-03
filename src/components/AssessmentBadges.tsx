import { Badge } from "@/components/ui";
import { ASSESSMENT_STATUS_LABEL, ASSESSMENT_STATUS_TONE, type AssessmentDisplayStatus } from "@/lib/assessment-records";
import { RATING_CLASS } from "@/lib/format";

const TONE_CLASS: Record<(typeof ASSESSMENT_STATUS_TONE)[AssessmentDisplayStatus], string> = {
  neutral: "border-line bg-surface-2 text-fg",
  info: "border-accent/40 bg-surface-2 text-accent",
  warning: RATING_CLASS.MODERATE,
  success: RATING_CLASS.LOW,
  danger: RATING_CLASS.HIGH,
};

export function AssessmentStatusBadge({ status }: { status: AssessmentDisplayStatus }) {
  return <Badge className={TONE_CLASS[ASSESSMENT_STATUS_TONE[status]]}>{ASSESSMENT_STATUS_LABEL[status]}</Badge>;
}

/** An approved score with its scale. A null score is "Not scored", never zero. */
export function ScoreValue({ score }: { score: number | string | { toString(): string } | null | undefined }) {
  if (score === null || score === undefined) return <span className="text-muted">Not scored</span>;
  return (
    <span className="font-mono">
      {Number(score.toString()).toFixed(1)}
      <span className="text-muted"> / 100</span>
    </span>
  );
}
