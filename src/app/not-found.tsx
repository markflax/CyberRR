import Link from "next/link";
import { activeNavSections } from "@/lib/navigation";

export default function NotFound() {
  const home = activeNavSections()[0]?.items[0]?.href ?? "/home";
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-muted">This page is not available. It may have been removed or is not part of the current product scope.</p>
      <Link className="link text-sm" href={home}>
        Go to home
      </Link>
    </main>
  );
}