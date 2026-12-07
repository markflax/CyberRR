import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getExceptionPrint } from "@/server/domains/exception/service";
import { fmtDate, fmtDateTime } from "@/lib/format";

type Props = { params: Promise<{ exceptionNumber: string }> };

export const metadata: Metadata = { title: "Exception report (print)" };

export default async function ExceptionPrintPage({ params }: Props) {
  const { exceptionNumber } = await params;
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof getExceptionPrint>>;
  try {
    data = await getExceptionPrint(ctx, exceptionNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const ex = data.exception;
  const effectiveStatus = data.effectiveStatus;
  return (
    <main className="mx-auto max-w-[900px] p-6 text-[12px] print:p-0">
      <div className="mb-4 flex gap-2 print:hidden">
        <PrintButton />
        <Link className="btn" href={`/exceptions/${ex.exceptionNumber}`}>
          Back to exception
        </Link>
      </div>
      <header className="mb-4 space-y-1">
        <h1 className="text-xl font-semibold">
          {ex.exceptionNumber} · {ex.title}
        </h1>
        <p>Exception report · generated {fmtDateTime(new Date(data.printedAt))} UTC</p>
        <p>
          <span className="font-semibold">Effective status: </span>
          {effectiveStatus} · Classification: {ex.classification}
        </p>
        <p>
          <span className="font-semibold">Category: </span>
          {ex.category.name}
        </p>
        <p>
          <span className="font-semibold">Risk owner: </span>
          {ex.riskOwner?.name ?? "—"}
        </p>
        <p>
          <span className="font-semibold">Validity: </span>
          Review due {ex.nextReviewDate ? fmtDate(ex.nextReviewDate) : "—"}
        </p>
      </header>
      <p className="text-muted">Printed from the cyber risk platform. Figures reflect your access at generation time.</p>
    </main>
  );
}