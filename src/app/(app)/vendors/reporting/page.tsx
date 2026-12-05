import { redirect } from "next/navigation";

/** Blade 2 reporting tab aliases the Governance reporting dashboard (G28). */
export default function VendorReportingTabPage() {
  redirect("/reporting/vendors");
}