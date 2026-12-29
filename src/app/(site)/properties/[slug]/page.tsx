import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, Bath, BedDouble, ChevronRight, Clock, DoorOpen, Info, MapPin, Ruler, Star, Users } from "lucide-react";
import { AmenityIcon } from "@/components/icons";
import { BookingWidget } from "@/components/site/BookingWidget";
import { Gallery } from "@/components/site/Gallery";
import { JsonLd } from "@/components/site/JsonLd";
import { RichDescription } from "@/components/site/RichDescription";
import { apiGetOrNull, type PropertyDetail } from "@/lib/api";
import { formatDate, formatTime } from "@/lib/dates";
import { formatBDT } from "@/lib/pricing";
import { absoluteUrl, apartmentJsonLd, breadcrumbJsonLd, clamp, webPageJsonLd } from "@/lib/seo";
import { getSettings, whatsappLink } from "@/lib/settings";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Once per page view: the metadata and the page share it. */
const load = cache(async (slug: string) => {
  if (!SLUG_RE.test(slug) || slug.length > 80) return null;
  return apiGetOrNull<PropertyDetail>(`/api/properties/${slug}`);
});

export async function generateMetadata({ params }: PageProps<"/properties/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) return { title: "Apartment not found", robots: { index: false } };
  const area = p.area || "Uttara";
  const city = p.city || "Dhaka";
  const title = `${p.name} — Furnished Apartment in ${area}, ${city}`;
  const description = clamp(
    `${p.summary || p.description || `Furnished apartment in ${area}, ${city}.`} From ${formatBDT(Number(p.nightlyPrice))} a night for up to ${p.maxGuests} guests. Book direct with the owner.`,
    160,
  );
  const images = p.images.slice(0, 3).map((i) => ({ url: i.url, alt: i.alt || p.name }));
  return {
    title,
    description,
    keywords: [
      p.name,
      `apartment in ${area}`,
      `furnished apartment ${city}`,
      `Airbnb ${area}`,
      `short stay ${area}`,
      `${p.bedrooms} bedroom apartment ${area}`,
    ],
    alternates: { canonical: `/properties/${p.slug}` },
    robots: p.isPlaceholder ? { index: false, follow: true } : undefined,
    openGraph: {
      title,
      description,
      type: "website",
      url: `/properties/${p.slug}`,
      images: images.length ? images : [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: p.name }],
    },
    twitter: { card: "summary_large_image", title, description, images: images.map((i) => i.url) },
  };
}

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PropertyPage({ params, searchParams }: PageProps<"/properties/[slug]">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const [p, settings] = await Promise.all([load(slug), getSettings()]);
  if (!p) notFound();

  const wa = whatsappLink(settings.whatsapp, `Hello Lakeview Stay, I'm interested in ${p.name}.`);
  const hasPin = p.latitude != null && p.longitude != null;
  const mapQuery = hasPin ?`${p.latitude},${p.longitude}` : `${p.approxLocation || `${p.area}, ${p.city}`}, Bangladesh`;
  const avgRating = p.reviews.length ? p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length : null;
  const area = p.area || "Uttara";
  const city = p.city || "Dhaka";
  const pageTitle = `${p.name} — Furnished Apartment in ${area}, ${city}`;
  const pageDescription = clamp(
    `${p.summary || p.description || `Furnished apartment in ${area}, ${city}.`} From ${formatBDT(Number(p.nightlyPrice))} a night for up to ${p.maxGuests} guests. Book direct with the owner.`,
    160,
  );
  const ogImage = p.images[0]?.url ?? "/opengraph-image.png";

  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      apartmentJsonLd(p),
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Apartments", path: "/properties" },
        { name: p.name, path: `/properties/${p.slug}` },
      ]),
      webPageJsonLd({
        path: `/properties/${p.slug}`,
        name: pageTitle,
        description: pageDescription,
        image: ogImage.startsWith("http") ? ogImage : absoluteUrl(ogImage),
      }),
    ],
  };

  return (
    <div className="container-page py-8 md:py-12">
      <nav aria-label="Breadcrumb" className="text-sm text-slate">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li><Link href="/" className="hover:text-charcoal">Home</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5" /></li>
          <li><Link href="/properties" className="hover:text-charcoal">Apartments</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5" /></li>
          <li aria-current="page" className="font-medium text-charcoal">{p.name}</li>
        </ol>
      </nav>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold md:text-4xl">{p.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-charcoal/70">
            <span className="flex items-center gap-1"><MapPin className="size-4 text-brand" aria-hidden /> {p.approxLocation || `${p.area}, ${p.city}`}</span>
            {avgRating && (
              <span className="flex items-center gap-1"><Star className="size-4 fill-current text-brand" aria-hidden /> {avgRating.toFixed(1)} · {p.reviews.length} review{p.reviews.length === 1 ? "" : "s"}</span>
            )}
          </p>
        </div>
      </header>

      <div className="mt-6">
        <Gallery images={p.images} name={p.name} />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-10">
          <ul className="flex flex-wrap gap-3 text-sm">
            <li className="badge bg-white px-4 py-2 text-charcoal shadow-card"><Users className="size-4 text-brand" aria-hidden /> Up to {p.maxGuests} guests</li>
            <li className="badge bg-white px-4 py-2 text-charcoal shadow-card"><BedDouble className="size-4 text-brand" aria-hidden /> {p.bedrooms} bedroom{p.bedrooms === 1 ? "" : "s"} · {p.beds} bed{p.beds === 1 ? "" : "s"}</li>
            <li className="badge bg-white px-4 py-2 text-charcoal shadow-card"><Bath className="size-4 text-brand" aria-hidden /> {p.bathrooms} bathroom{p.bathrooms === 1 ? "" : "s"}</li>
            {p.sizeSqft ? <li className="badge bg-white px-4 py-2 text-charcoal shadow-card"><Ruler className="size-4 text-brand" aria-hidden /> {p.sizeSqft.toLocaleString("en-US")} sq ft</li> : null}
            <li className="badge bg-white px-4 py-2 text-charcoal shadow-card"><Clock className="size-4 text-brand" aria-hidden /> Min. {p.minNights} night{p.minNights === 1 ? "" : "s"}</li>
          </ul>

          {(p.summary || p.description) && (
            <section aria-labelledby="about-h">
              <h2 id="about-h" className="text-2xl font-bold">About this apartment</h2>
              {p.summary && <p className="mt-3 max-w-2xl text-lg leading-relaxed text-charcoal/80">{p.summary}</p>}
              {p.description && <RichDescription text={p.description} summary={p.summary} />}
            </section>
          )}

          <section aria-labelledby="direct-h" className="rounded-3xl border border-line bg-white p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 id="direct-h" className="text-2xl font-bold">Book direct instead of Airbnb</h2>
                <p className="mt-3 max-w-2xl leading-relaxed text-charcoal/70">
                  {p.name} is let by the owners, so you are not booking through a platform. {area ? `In ${area}, ${city}, ` : ""}
                  you pay the BDT rate shown above with no guest service fee added by us, and your dates are confirmed by a person.
                </p>
              </div>
              <Link href="/uttara" className="btn btn-ghost btn-sm">Uttara stay guide</Link>
            </div>
            <ul className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
              {[
                { t: "Straight to the owner", d: "Early check-in, a late arrival or a question — you talk to the people who run the apartment." },
                { t: "Airbnb calendar included", d: "Availability combines direct bookings, manual blocks and our Airbnb feed." },
                { t: "Pay after confirmation", d: "Send a request first; payment details follow once your dates are confirmed." },
              ].map((x) => (
                <li key={x.t} className="rounded-2xl bg-ivory/70 p-4">
                  <BadgeCheck className="size-5 text-brand" aria-hidden />
                  <span className="mt-2 block font-semibold">{x.t}</span>
                  <span className="mt-1 block leading-relaxed text-charcoal/65">{x.d}</span>
                </li>
              ))}
            </ul>
          </section>

          {p.amenities.length > 0 && (
            <section aria-labelledby="amen-h">
              <h2 id="amen-h" className="text-2xl font-bold">What this place offers</h2>
              <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-3">
                {p.amenities.map((a) => (
                  <li key={a.id} className="flex items-center gap-2.5 text-sm text-charcoal/80">
                    <AmenityIcon name={a.icon} className="size-5 text-brand" /> {a.name}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="rules-h" className="grid gap-6 sm:grid-cols-2">
            <div className="card p-6">
              <h2 id="rules-h" className="flex items-center gap-2 text-lg font-bold"><DoorOpen className="size-5 text-brand" aria-hidden /> Check-in & check-out</h2>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between"><dt className="text-slate">Check-in from</dt><dd className="font-semibold">{formatTime(p.checkInTime)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate">Check-out by</dt><dd className="font-semibold">{formatTime(p.checkOutTime)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate">Stay length</dt><dd className="font-semibold">{p.minNights}–{p.maxNights} nights</dd></div>
                {p.cleaningFee > 0 && <div className="flex justify-between"><dt className="text-slate">Cleaning fee</dt><dd className="font-semibold">{formatBDT(p.cleaningFee)}</dd></div>}
              </dl>
            </div>
            {p.houseRules.length > 0 && (
              <div className="card p-6">
                <h2 className="flex items-center gap-2 text-lg font-bold"><Info className="size-5 text-brand" aria-hidden /> House rules</h2>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-charcoal/80">
                  {p.houseRules.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            )}
          </section>

          <section aria-labelledby="map-h">
            <h2 id="map-h" className="text-2xl font-bold">Location</h2>
            {hasPin ? (
              <p className="mt-2 text-sm text-charcoal/70">
                {p.approxLocation || `${p.area}, ${p.city}`}.{" "}
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noopener noreferrer" className="font-medium text-brand underline-offset-4 hover:underline">
                  Open in Google Maps
                </a>
              </p>
            ) : (
              <p className="mt-2 text-sm text-charcoal/70">{p.approxLocation || `${p.area}, ${p.city}`}. The exact address is shared after your booking is confirmed.</p>
            )}
            <p className="mt-2 text-sm text-charcoal/60">
              New to the area? Read our guide to{" "}
              <Link href="/uttara" className="font-medium text-brand underline-offset-4 hover:underline">where to stay in Uttara</Link>.
            </p>
            <div className="mt-4 overflow-hidden rounded-[1.5rem] border border-line">
              <iframe
                title={hasPin ? `Map showing ${p.name}` : `Map showing the area of ${p.name}`}
                src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=${hasPin ? 17 : 14}&output=embed`}
                className="h-[340px] w-full"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </section>

          {p.reviews.length > 0 && (
            <section aria-labelledby="rev-h">
              <h2 id="rev-h" className="text-2xl font-bold">Guest reviews</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {p.reviews.slice(0, 12).map((r) => (
                  <figure key={r.id} className="card p-5">
                    <div className="flex gap-0.5 text-brand" aria-label={`${r.rating} out of 5 stars`}>
                      {Array.from({ length: 5 }, (_, i) => <Star key={i} className={`size-4 ${i < r.rating ? "fill-current" : "opacity-25"}`} aria-hidden />)}
                    </div>
                    <blockquote className="mt-3 text-sm leading-relaxed text-charcoal/80">“{r.comment}”</blockquote>
                    <figcaption className="mt-3 text-xs text-slate">
                      <span className="font-semibold text-charcoal">{r.guestName}</span>
                      {r.guestOrigin && <> · {r.guestOrigin}</>} · {formatDate(r.createdAt.slice(0, 10), { month: "short", year: "numeric" })}
                    </figcaption>
                  </figure>
                ))}
              </div>
              <Link href={`/reviews?property=${encodeURIComponent(p.slug)}`} className="btn btn-ghost btn-sm mt-4">See all {p.reviews.length > 12 ? `${p.reviews.length} ` : ""}reviews</Link>
            </section>
          )}
        </div>

        <aside id="book" className="scroll-mt-24 lg:sticky lg:top-24 lg:self-start" aria-label="Book this apartment">
          <BookingWidget
            property={{
              id: p.id,
              slug: p.slug,
              name: p.name,
              nightlyPrice: p.nightlyPrice,
              cleaningFee: p.cleaningFee,
              minNights: p.minNights,
              maxNights: p.maxNights,
              maxGuests: p.maxGuests,
              checkInTime: p.checkInTime,
              checkOutTime: p.checkOutTime,
            }}
            availability={p.availability}
            initial={{ checkIn: one(sp.checkIn), checkOut: one(sp.checkOut), guests: Number(one(sp.guests)) || undefined }}
            whatsappHref={wa}
          />
          <p className="mt-3 px-2 text-xs text-slate">
            Availability combines our direct bookings, manual blocks and our Airbnb calendar (imported periodically, not in real time). Every request is re-checked before it is confirmed.
          </p>
        </aside>
      </div>

      <JsonLd data={ld} />
    </div>
  );
}
