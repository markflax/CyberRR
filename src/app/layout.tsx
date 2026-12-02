import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Cyber Risk Platform", template: "%s · Cyber Risk Platform" },
  description: "Enterprise cyber risk intelligence and governance",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const dark = (await cookies()).get("theme")?.value === "dark";
  return (
    <html lang="en" className={dark ? "dark" : undefined}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
