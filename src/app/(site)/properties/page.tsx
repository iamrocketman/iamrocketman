import type { Metadata } from "next";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { JsonLd } from "@/components/site/JsonLd";
import { PropertyCard } from "@/components/site/PropertyCard";
import { SearchBar } from "@/components/site/SearchBar";
import { formatDate, isValidISODate } from "@/lib/dates";
import { apiGet, type PublicProperty } from "@/lib/api";
import { absoluteUrl, breadcrumbJsonLd, itemListJsonLd, webPageJsonLd } from "@/lib/seo";

const TITLE = "Apartments for Rent in Uttara, Dhaka — Short & Long Stay";
const DESCRIPTION =
  "Browse furnished apartments in Uttara, Dhaka: a lakeside 3-bedroom in Sector 3 and a 3-bedroom family flat in Sector 10. Live availability, BDT prices and direct booking.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/properties" },
  keywords: [
    "apartments for rent Uttara",
    "short stay apartment Uttara Dhaka",
    "furnished apartment Uttara",
    "Airbnb Uttara",
    "3 bedroom apartment Uttara",
    "3 bedroom apartment Uttara Sector 10",
  ],
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/properties",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Lakeview Stay apartments in Uttara, Dhaka" }],
  },
};

const SORTS = [
  { v: "recommended", l: "Recommended" },
  { v: "price-asc", l: "Price: low to high" },
  { v: "price-desc", l: "Price: high to low" },
  { v: "guests", l: "Most guests" },
] as const;

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PropertiesPage({ searchParams }: PageProps<"/properties">) {
  const sp = await searchParams;
  const checkIn = one(sp.checkIn);
  const checkOut = one(sp.checkOut);
  const validDates = isValidISODate(checkIn) && isValidISODate(checkOut) && checkOut > checkIn;
  const guests = Math.min(Math.max(Number(one(sp.guests)) || 0, 0), 50) || undefined;
  const minBedrooms = Math.min(Math.max(Number(one(sp.bedrooms)) || 0, 0), 20) || undefined;
  const sortRaw = one(sp.sort);
  const sort = SORTS.find((s) => s.v === sortRaw)?.v ?? "recommended";
  const onlyAvailable = one(sp.available) === "1";

  const q = new URLSearchParams({ sort });
  if (validDates) {
    q.set("checkIn", checkIn);
    q.set("checkOut", checkOut);
    if (onlyAvailable) q.set("availableOnly", "true");
  }
  if (guests) q.set("guests", String(guests));
  if (minBedrooms) q.set("bedrooms", String(minBedrooms));
  const results = await apiGet<PublicProperty[]>(`/api/properties?${q}`);

  const carry = new URLSearchParams();
  if (validDates) {
    carry.set("checkIn", checkIn);
    carry.set("checkOut", checkOut);
  }
  if (guests) carry.set("guests", String(guests));

  const datesUnknown = validDates && results.some((p) => p.availableForDates === undefined);

  return (
    <div className="container-page py-10 md:py-14">
      <header className="max-w-3xl">
        <p className="eyebrow">Short &amp; long stays · Uttara, Dhaka</p>
        <h1 className="mt-2 text-3xl font-extrabold md:text-5xl">Furnished apartments in Uttara</h1>
        <p className="mt-4 leading-relaxed text-charcoal/70">
          Two calm, fully furnished apartments — a lakeside 3-bedroom in Sector 3 and a 2-bedroom in Sector 10 — both minutes from
          Hazrat Shahjalal International Airport. Compare prices in BDT, check live availability and book direct with the owner.
        </p>
        <p className="mt-3 text-sm text-slate">
          {datesUnknown
            ? "We can't check these dates right now. Please try again in a few minutes, or ask us on WhatsApp."
            : validDates
            ? `Showing availability for ${formatDate(checkIn)} – ${formatDate(checkOut)}${guests ? ` · ${guests} guest${guests > 1 ? "s" : ""}` : ""}.`
            : "Choose dates to see which apartments are available."}
        </p>
      </header>

      <div className="relative mt-8">
        <div className="pointer-events-none absolute -left-4 -top-6 h-28 w-72 rounded-full bg-brand/20 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-6 right-24 h-28 w-80 rounded-full bg-amber-300/35 blur-3xl" aria-hidden />
        <SearchBar compact initial={{ checkIn: validDates ? checkIn : undefined, checkOut: validDates ? checkOut : undefined, guests }} />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside aria-label="Filters">
          <form method="get" className="card sticky top-24 space-y-6 p-5">
            <p className="flex items-center gap-2 font-display font-bold">
              <SlidersHorizontal className="size-4" aria-hidden /> Filters
            </p>
            {validDates && (
              <>
                <input type="hidden" name="checkIn" value={checkIn} />
                <input type="hidden" name="checkOut" value={checkOut} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="available" value="1" defaultChecked={onlyAvailable} className="size-4 accent-brand" />
                  Only show available
                </label>
              </>
            )}
            <div>
              <label className="label" htmlFor="f-guests">Guests</label>
              <select id="f-guests" name="guests" defaultValue={guests ?? ""} className="field">
                <option value="">Any</option>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n}+</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-bed">Bedrooms</label>
              <select id="f-bed" name="bedrooms" defaultValue={minBedrooms ?? ""} className="field">
                <option value="">Any</option>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>{n}+</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-sort">Sort by</label>
              <select id="f-sort" name="sort" defaultValue={sort} className="field">
                {SORTS.map((s) => (
                  <option key={s.v} value={s.v}>{s.l}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button className="btn btn-dark btn-sm flex-1" type="submit">Apply</button>
              <Link href="/properties" className="btn btn-ghost btn-sm">Reset</Link>
            </div>
          </form>
        </aside>

        <section aria-live="polite" aria-label="Results">
          <p className="mb-4 text-sm text-slate">
            {results.length} apartment{results.length === 1 ? "" : "s"}
          </p>
          {results.length ? (
            <div className={`grid gap-6 sm:grid-cols-2 md:gap-8 ${results.length >= 3 ? "xl:grid-cols-3" : ""}`}>
              {results.map((p, i) => (
                <PropertyCard key={p.id} p={p} available={p.availableForDates} query={carry.toString()} priority={i < 2} />
              ))}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-line bg-white p-12 text-center">
              <p className="font-display text-lg font-bold">No apartments match those filters</p>
              <p className="mt-2 text-slate">Try different dates or fewer filters.</p>
              <Link href="/properties" className="btn btn-dark mt-6">Clear filters</Link>
            </div>
          )}
        </section>
      </div>

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            webPageJsonLd({ path: "/properties", name: TITLE, description: DESCRIPTION, image: absoluteUrl("/opengraph-image.png") }),
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Apartments", path: "/properties" },
            ]),
            itemListJsonLd(results),
          ],
        }}
      />
    </div>
  );
}
