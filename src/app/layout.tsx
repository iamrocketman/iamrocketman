import type { Metadata, Viewport } from "next";
import { Fraunces, Montserrat } from "next/font/google";
import { SITE_URL } from "@/lib/seo";
import "./globals.css";

const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], display: "swap" });
// Serif accent for a few italic words in headings (Montserrat stays the brand font).
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], style: ["italic"], display: "swap" });

const DESCRIPTION =
  "Fully furnished serviced apartments in Uttara, Dhaka — an Airbnb-style stay minutes from Shahjalal International Airport. Book direct with the owner, clear prices in BDT, no platform service fee.";

const KEYWORDS = [
  "furnished apartment Uttara",
  "apartment for rent Uttara Dhaka",
  "Airbnb Uttara",
  "Airbnb alternative Uttara",
  "serviced apartment Uttara",
  "short stay Uttara Dhaka",
  "apartment near Shahjalal Airport",
  "Uttara Sector 3 apartment",
  "Uttara Sector 10 apartment",
  "Lakeview Stay Dhaka",
];

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Furnished Apartments in Uttara, Dhaka | Lakeview Stay", template: "%s · Lakeview Stay" },
  description: DESCRIPTION,
  keywords: KEYWORDS,
  applicationName: "Lakeview Stay",
  authors: [{ name: "Lakeview Stay", url: SITE_URL }],
  creator: "Lakeview Stay",
  publisher: "Lakeview Stay",
  category: "travel",
  openGraph: {
    type: "website",
    siteName: "Lakeview Stay",
    locale: "en_GB",
    title: "Furnished Apartments in Uttara, Dhaka | Lakeview Stay",
    description: DESCRIPTION,
    url: "/",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Lakeview Stay — furnished apartments in Uttara, Dhaka" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Furnished Apartments in Uttara, Dhaka | Lakeview Stay",
    description: DESCRIPTION,
    images: ["/opengraph-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
};

export const viewport: Viewport = { themeColor: "#F8F4EC" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${montserrat.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
