import { NextResponse } from "next/server";
import { assertDatabaseProtections } from "@/server/db-protections";

export const dynamic = "force-dynamic";

/**
 * Health: the database is reachable and holds its governance protections (audit triggers,
 * integrity constraints, restricted audit privileges). Public, so it discloses nothing beyond
 * ok or unavailable; the reason is written to the server log.
 */
export async function GET() {
  try {
    await assertDatabaseProtections();
    return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
