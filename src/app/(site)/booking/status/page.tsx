import type { Metadata } from "next";
import { StatusLookup } from "./StatusLookup";

export const metadata: Metadata = {
  title: "Check your booking",
  description: "Look up the status of your Lakeview Stay booking request with your booking number and your email or phone number.",
  robots: { index: false },
};

export default async function BookingStatusPage({ searchParams }: PageProps<"/booking/status">) {
  const sp = await searchParams;
  const ref = typeof sp.ref === "string" ? sp.ref.trim().toUpperCase().slice(0, 20) : "";
  return (
    <div className="container-page max-w-xl py-12 md:py-16">
      <p className="eyebrow">My booking</p>
      <h1 className="mt-2 text-3xl font-extrabold md:text-4xl">Check your booking</h1>
      <p className="mt-3 text-charcoal/70">Enter your booking number (e.g. LS-7KQ2MX9P) from our emails and the email or phone number you used for the request.</p>
      <StatusLookup defaultReference={ref} />
    </div>
  );
}
