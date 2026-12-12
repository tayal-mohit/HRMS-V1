import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "HRMS Platform — Multi-Tenant Enterprise HR & Payroll",
  description:
    "Zero-Trust Multi-Tenant SaaS HRMS: Employee Lifecycle, Attendance, Payroll, Income Tax & Recruitment.",
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
