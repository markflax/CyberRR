import type { Metadata } from "next";
import { ExceptionRegister, type SearchParams } from "../_components/ExceptionRegister";

export const metadata: Metadata = { title: "My Exceptions" };

export default function MyExceptionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <ExceptionRegister
      basePath="/exceptions/mine"
      title="My Exceptions"
      description="Exceptions you requested, own (as exception, business, risk, technical or control owner) or assessed."
      preset={{ mine: "1" }}
      searchParams={searchParams}
    />
  );
}
