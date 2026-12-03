import { qs } from "@/lib/format";

/**
 * Downloads the register as CSV with the filters now applied. The export route applies the same
 * authorization filter as the register and audits the export; the button is shown only to callers
 * with the module's export permission, and the route checks it again.
 */
export function ExportButton({ href, params }: { href: string; params: Record<string, string | undefined> }) {
  return (
    <a className="btn" href={`${href}${qs(params)}`}>
      Export CSV
    </a>
  );
}
