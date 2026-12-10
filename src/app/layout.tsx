import type { Metadata, Viewport } from "next";
import { Fraunces, Montserrat } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], display: "swap" });
// Serif accent for a few italic words in headings (Montserrat stays the brand font).
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], style: ["italic"], display: "swap" });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "Lakeview Stay — Furnished Apartments in Uttara, Dhaka", template: "%s · Lakeview Stay" },
  description: "Stay Comfortably. Feel at Home. Furnished apartments in Uttara, Dhaka with direct booking, clear pricing and friendly local hosts.",
  applicationName: "Lakeview Stay",
  openGraph: { type: "website", siteName: "Lakeview Stay", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#F8F4EC" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${montserrat.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
