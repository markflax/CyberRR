import Link from "next/link";
import { listVendorIntakes } from "@/server/domains/vendor/intake/service";
import { vendorLifecycleLabel } from "@/lib/vendors";
import { fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { Alert } from "@/components/ui";
import { can } from "@/server/authz/authorize";

export default async function VendorIntakePage() {
  const ctx = await getContext();
  if (!can(ctx, "vendor.view")) return <Alert tone="error">Your role does not allow viewing vendor intake.</Alert>;
  const rows = await listVendorIntakes(ctx);

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Vendor Intake</h1>
        <p>Onboarding requests with routing for security, privacy and legal reviews.</p>
        <Link className="button primary" href="/vendors/intake/new">
          Start intake
        </Link>
      </header>
      <section className="panel">
        <table className="register">
          <thead>
            <tr>
              <th scope="col">Vendor</th>
              <th scope="col">Status</th>
              <th scope="col">Assessment</th>
              <th scope="col">Requested</th>
              <th scope="col">Reviews required</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.id}>
                <td>
                  <Link href={`/vendors/intake/${v.vendorNumber}`}>{v.legalName}</Link>
                  <span className="muted">{v.vendorNumber}</span>
                </td>
                <td>{vendorLifecycleLabel(v.lifecycleStatus)}</td>
                <td>{v.intake?.intakeAssessment.assessmentNumber ?? "—"}</td>
                <td>{v.intake ? fmtDateTime(v.intake.requestedAt) : "—"}</td>
                <td>
                  {v.intake
                    ? [
                        v.intake.requiresSecurityAssessment && "Security",
                        v.intake.requiresPrivacyImpactAssessment && "Privacy",
                        v.intake.requiresLegalReview && "Legal",
                      ]
                        .filter(Boolean)
                        .join(", ") || "None derived yet"
                    : "—"}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={5}>No vendor intake requests yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}