import type { Metadata } from "next";
import { getContext } from "@/server/auth/session";
import { getExceptionFormOptions } from "@/server/domains/exception/service";
import { ExceptionRegister, type SearchParams } from "../_components/ExceptionRegister";

export const metadata: Metadata = { title: "Expiring Exceptions" };

export default async function ExpiringExceptionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { policy } = await getExceptionFormOptions(await getContext());
  return (
    <ExceptionRegister
      basePath="/exceptions/expiring"
      title="Expiring Exceptions"
      description={`Exceptions in effect today that expire within ${policy.expiringWindowDays} days (the window set in the exception policy). Renewal requests arrive in a later release; until then a new exception must be requested before expiry.`}
      preset={{ expiringWithinDays: String(policy.expiringWindowDays) }}
      defaults={{ sort: "currentExpirationDate", dir: "asc" }}
      searchParams={searchParams}
    />
  );
}
