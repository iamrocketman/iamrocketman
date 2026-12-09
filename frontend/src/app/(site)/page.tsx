import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarCheck2, HandCoins, MapPin, MessageCircle, Plane, ShoppingBag, Star, Utensils } from "lucide-react";
import { Faq, FAQS } from "@/components/site/Faq";
import { PropertyCard } from "@/components/site/PropertyCard";
import { SearchBar } from "@/components/site/SearchBar";
import { AmenityIcon } from "@/components/icons";
import { apiGet, type AmenityDto, type PublicProperty, type ReviewDto } from "@/lib/api";
import { getSettings, whatsappLink } from "@/lib/settings";
import { formatBDT } from "@/lib/pricing";

const WHY = [
  { icon: HandCoins, title: "Clear prices in BDT", text: "Nightly rate and any cleaning fee shown up front. The total is calculated before you send a request." },
  { icon: CalendarCheck2, title: "Up-to-date availability", text: "Direct bookings and our Airbnb calendar are combined, and every request is re-checked before confirmation." },
  { icon: BadgeCheck, title: "Book direct with the owner", text: "Talk to the people who look after the apartment — no middlemen, and a real person confirms your stay." },
  { icon: MessageCircle, title: "Easy to reach", text: "Questions before or during your stay? Call or message us on WhatsApp." },
];

// Always render with live data from the API.
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [properties, allReviews, settings, allAmenities] = await Promise.all([
    apiGet<PublicProperty[]>("/api/properties").catch(() => [] as PublicProperty[]),
    apiGet<ReviewDto[]>("/api/reviews").catch(() => [] as ReviewDto[]),
    getSettings(),
    // amenities offered by at least one active apartment
    apiGet<AmenityDto[]>("/api/amenities").catch(() => [] as AmenityDto[]),
  ]);
  const reviews = allReviews.slice(0, 3);
  const amenities = allAmenities.slice(0, 12);
  const featuredOnly = properties.filter((p) => p.isFeatured);
  const featured = (featuredOnly.length ? featuredOnly : properties).slice(0, 3);
  const wa = whatsappLink(settings.whatsapp);

  // Photos come from the real listings; pick by their descriptions, fall back to the first photos.
  const photos = properties.flatMap((p) => p.images.map((i) => ({ url: i.url, alt: i.alt || p.name })));
  const pick = (re: RegExp) => photos.find((i) => re.test(i.alt));
  const heroImg = pick(/^lake/i) ?? photos[0];
  const ctaImg = pick(/living room/i) ?? photos[1] ?? heroImg;
  const around = [pick(/walking path/i), pick(/balcony with green/i), pick(/lake view/i), pick(/building/i)]
    .filter((i): i is { url: string; alt: string } => !!i && i.url !== heroImg?.url)
    .slice(0, 3);
  const prices = properties.map((p) => Number(p.nightlyPrice)).filter((n) => n > 0);
  const fromPrice = prices.length ? Math.min(...prices) : null;

  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };

  const facts = [
    { k: String(properties.length || 2), v: `furnished apartment${properties.length === 1 ? "" : "s"} in Uttara` },
    ...(fromPrice ? [{ k: formatBDT(fromPrice), v: "a night, all prices in taka" }] : []),
    { k: "Minutes", v: "from Shahjalal International Airport" },
    { k: "Pay later", v: "only after we confirm your dates" },
  ];

  return (
    <>
      {/* HERO: full photo, headline and search on top */}
      <section className="px-2 pt-2 sm:px-4">
        <div className="relative isolate overflow-hidden rounded-[1.75rem] bg-charcoal md:rounded-[2.5rem]">
          {heroImg && (
            // Taller than the frame on phones and anchored to the top, so a caption printed along the
            // bottom edge of a photo stays out of view.
            <div className="absolute inset-x-0 top-0 -z-20 h-[132%] md:h-full">
              <Image src={heroImg.url} alt={heroImg.alt} fill priority sizes="100vw" className="animate-hero-zoom object-cover object-top md:object-[center_38%]" />
            </div>
          )}
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/20 to-black/0" aria-hidden />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/40 via-black/10 to-transparent" aria-hidden />
          {/* phones: the text covers most of the photo, so darken it evenly for contrast */}
          <div className="absolute inset-0 -z-10 bg-black/30 md:hidden" aria-hidden />
          <div className="container-page flex min-h-[600px] flex-col justify-end pb-6 pt-28 sm:min-h-[680px] md:pb-10 lg:min-h-[740px]">
            <div className="animate-fade-up">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-white/80">
                <span className="h-px w-8 bg-white/60" aria-hidden /> Furnished apartments · Uttara, Dhaka
              </p>
              <h1 className="mt-5 max-w-4xl text-[2.6rem] font-extrabold leading-[1.02] text-white sm:text-6xl lg:text-[5.25rem]">
                Stay comfortably.
                <br />
                <span className="accent font-normal text-[#f5d9c8]">Feel at home.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
                Calm, fully furnished apartments in green, lakeside Uttara, minutes from the airport. Book directly with the owner.
              </p>
            </div>
            <div className="on-photo relative mt-8 max-w-3xl animate-fade-up [animation-delay:120ms]">
              <SearchBar />
            </div>
            <ul className="mt-5 flex flex-wrap gap-2 text-[13px] font-medium text-white/90">
              {[
                { icon: BadgeCheck, t: "Request now, pay after confirmation" },
                { icon: CalendarCheck2, t: "Calendar synced with Airbnb" },
              ].map(({ icon: Icon, t }) => (
                <li key={t} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/20 backdrop-blur-md">
                  <Icon className="size-4" aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* FACTS */}
      <section aria-label="At a glance" className="container-page">
        <dl className="mt-6 grid grid-cols-2 gap-y-6 rounded-[1.75rem] border border-line bg-white px-5 py-6 shadow-card md:mt-8 md:grid-cols-4 md:divide-x md:divide-line md:px-2">
          {facts.map(({ k, v }) => (
            <div key={v} className="flex flex-col px-2 md:px-6">
              <dt className="order-last mt-1 text-[13px] leading-snug text-charcoal/60">{v}</dt>
              <dd className="font-display text-2xl font-extrabold tracking-tight text-charcoal md:text-3xl">{k}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* FEATURED */}
      <section className="py-16 md:py-24" aria-labelledby="featured-h">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Our apartments</p>
              <h2 id="featured-h" className="mt-3 text-3xl font-extrabold md:text-5xl">
                Homes worth <span className="accent font-normal text-brand">coming back to</span>
              </h2>
            </div>
            <Link href="/properties" className="group flex items-center gap-1.5 font-semibold text-brand">
              See all apartments <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </Link>
          </div>
          {featured.length ? (
            <div className={`mt-10 grid gap-6 sm:grid-cols-2 md:gap-8 ${featured.length >= 3 ? "lg:grid-cols-3" : ""}`}>
              {featured.map((p, i) => (
                <PropertyCard key={p.id} p={p} priority={i === 0} />
              ))}
            </div>
          ) : (
            <p className="mt-10 rounded-2xl border border-dashed border-line bg-white p-10 text-center text-slate">New apartments are being added. Please check back soon.</p>
          )}
        </div>
      </section>

      {/* AROUND: neighbourhood photos */}
      {around.length >= 2 && (
        <section className="pb-16 md:pb-24" aria-labelledby="around-h">
          <div className="container-page grid items-center gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
            <div>
              <p className="eyebrow">The neighbourhood</p>
              <h2 id="around-h" className="mt-3 text-3xl font-extrabold md:text-5xl">
                Green, quiet <span className="accent font-normal text-brand">and close to everything</span>
              </h2>
              <p className="mt-5 max-w-lg leading-relaxed text-charcoal/70">
                Uttara is one of Dhaka&apos;s calmest areas: lakes, tree-lined walking paths and leafy balconies, with cafés, bakeries and
                supermarkets a short walk away.
              </p>
              <ul className="mt-8 space-y-4">
                {[
                  { icon: Plane, t: "Hazrat Shahjalal International Airport", d: "A short drive away" },
                  { icon: Utensils, t: "Cafés and restaurants", d: "Several within a few minutes' walk" },
                  { icon: ShoppingBag, t: "Supermarkets", d: "Everyday shopping close by" },
                ].map(({ icon: Icon, t, d }) => (
                  <li key={t} className="flex items-center gap-4">
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span>
                      <span className="block font-semibold">{t}</span>
                      <span className="block text-sm text-charcoal/60">{d}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="grid h-[420px] grid-cols-2 grid-rows-2 gap-3 sm:h-[520px]">
              {around.map((img, i) => (
                <figure
                  key={img.url}
                  className={`group relative overflow-hidden rounded-[1.75rem] ${i === 0 ? "row-span-2" : ""} ${around.length === 2 && i === 1 ? "row-span-2" : ""}`}
                >
                  <Image src={img.url} alt={img.alt} fill sizes="(min-width:1024px) 28vw, 50vw" className="object-cover transition-transform duration-700 group-hover:scale-105" />
                  <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-4 pt-10 text-sm font-medium text-white">
                    {img.alt}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* WHY */}
      <section id="why" className="scroll-mt-24 bg-white py-16 md:py-24" aria-labelledby="why-h">
        <div className="container-page grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <p className="eyebrow">Why Lakeview Stay</p>
            <h2 id="why-h" className="mt-3 text-3xl font-extrabold md:text-5xl">
              A simple, <span className="accent font-normal text-brand">trustworthy</span> way to stay in Dhaka
            </h2>
            <p className="mt-5 max-w-md leading-relaxed text-charcoal/70">No agents and no surprises: you deal with the people who look after the apartment.</p>
          </div>
          <ol className="divide-y divide-line border-y border-line">
            {WHY.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="grid grid-cols-[auto_1fr] gap-x-5 py-7 sm:grid-cols-[4rem_1fr_auto] sm:items-start">
                <span className="accent text-3xl text-brand/70 sm:text-4xl" aria-hidden>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="text-lg font-bold md:text-xl">{title}</h3>
                  <p className="mt-2 max-w-xl leading-relaxed text-charcoal/70">{text}</p>
                </div>
                <Icon className="hidden size-6 text-charcoal/30 sm:block" aria-hidden />
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* AMENITIES */}
      {amenities.length > 0 && (
        <section className="py-16 md:py-24" aria-labelledby="amen-h">
          <div className="container-page grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-center">
            <div>
              <p className="eyebrow">Amenities & facilities</p>
              <h2 id="amen-h" className="mt-3 text-3xl font-extrabold md:text-5xl">Everything you need for a <span className="accent font-normal text-brand">comfortable stay</span></h2>
              <p className="mt-4 text-charcoal/70">Facilities vary by apartment — each listing shows exactly what&apos;s included.</p>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {amenities.map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 text-sm font-medium">
                  <AmenityIcon name={a.icon} className="size-5 shrink-0 text-brand" />
                  {a.name}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* LOCATION */}
      <section id="location" className="scroll-mt-24 bg-charcoal py-16 text-white md:py-24" aria-labelledby="loc-h">
        <div className="container-page grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="eyebrow text-brand-soft">Location</p>
            <h2 id="loc-h" className="mt-3 text-3xl font-extrabold md:text-5xl">Based in <span className="accent font-normal text-[#f5d9c8]">Uttara, Dhaka</span></h2>
            <p className="mt-4 max-w-lg leading-relaxed text-white/70">
              Uttara is a planned residential area in the north of Dhaka, convenient for the airport and with everyday shops and restaurants nearby. The exact address is shared after your booking is confirmed.
            </p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-3">
              {[
                { icon: Plane, t: "Airport", d: "Hazrat Shahjalal International is nearby" },
                { icon: ShoppingBag, t: "Shopping", d: "Markets and malls in the area" },
                { icon: Utensils, t: "Dining", d: "Plenty of restaurants and cafés" },
              ].map(({ icon: Icon, t, d }) => (
                <li key={t} className="rounded-2xl bg-white/5 p-4">
                  <Icon className="size-5 text-brand" aria-hidden />
                  <p className="mt-3 font-semibold">{t}</p>
                  <p className="mt-1 text-sm text-white/60">{d}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="overflow-hidden rounded-[2rem] border border-white/10">
            <iframe
              title="Map of Uttara, Dhaka"
              src="https://www.google.com/maps?q=Uttara,+Dhaka,+Bangladesh&z=13&output=embed"
              className="h-[360px] w-full grayscale-[30%]"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </div>
      </section>

      {/* TESTIMONIALS — only real, published reviews */}
      {reviews.length > 0 && (
        <section className="py-16 md:py-24" aria-labelledby="rev-h">
          <div className="container-page">
            <p className="eyebrow">Guest reviews</p>
            <h2 id="rev-h" className="mt-3 text-3xl font-extrabold md:text-5xl">What our guests say</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {reviews.map((r) => (
                <figure key={r.id} className="card flex flex-col p-7">
                  <div className="flex gap-0.5 text-brand" aria-label={`${r.rating} out of 5 stars`}>
                    {Array.from({ length: 5 }, (_, i) => (
                      <Star key={i} className={`size-4 ${i < r.rating ? "fill-current" : "opacity-25"}`} aria-hidden />
                    ))}
                  </div>
                  <blockquote className="mt-4 flex-1 leading-relaxed text-charcoal/80">“{r.comment}”</blockquote>
                  <figcaption className="mt-6 text-sm">
                    <span className="font-semibold">{r.guestName}</span>
                    {r.guestOrigin && <span className="text-slate"> · {r.guestOrigin}</span>}
                    {r.propertyName && <span className="block text-xs text-slate">Stayed at {r.propertyName}</span>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section id="faq" className="scroll-mt-24 bg-white py-16 md:py-24" aria-labelledby="faq-h">
        <div className="container-page grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div>
            <p className="eyebrow">FAQ</p>
            <h2 id="faq-h" className="mt-3 text-3xl font-extrabold md:text-5xl">Good to <span className="accent font-normal text-brand">know</span></h2>
            <p className="mt-4 text-charcoal/70">Can&apos;t find your answer? We&apos;re happy to help.</p>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-dark mt-6">
                <MessageCircle className="size-4" aria-hidden /> Ask on WhatsApp
              </a>
            )}
          </div>
          <Faq />
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 md:py-20">
        <div className="container-page">
          <div className="relative isolate overflow-hidden rounded-[2.5rem] bg-charcoal px-7 py-16 text-white md:px-16 md:py-20">
            {ctaImg && <Image src={ctaImg.url} alt="" fill sizes="100vw" className="-z-20 object-cover" aria-hidden />}
            <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/85 via-black/60 to-black/20" aria-hidden />
            <Image src="/brand/symbol-white-256.png" alt="" width={256} height={256} className="pointer-events-none absolute -bottom-10 -right-6 -z-10 opacity-10" aria-hidden />
            <p className="eyebrow text-white/70">Book direct</p>
            <h2 className="mt-3 max-w-2xl text-3xl font-extrabold md:text-5xl">
              Ready for a <span className="accent font-normal text-[#f5d9c8]">comfortable stay</span> in Dhaka?
            </h2>
            <p className="mt-4 max-w-lg text-white/80">Check live availability and send your request in under two minutes. You only pay once we confirm.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/properties" className="btn btn-primary">
                Browse apartments <ArrowRight className="size-4" aria-hidden />
              </Link>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="btn bg-white/10 text-white ring-1 ring-white/30 backdrop-blur hover:bg-white/20">
                  <MessageCircle className="size-4" aria-hidden /> WhatsApp us
                </a>
              )}
            </div>
            <p className="mt-8 flex items-center gap-1.5 text-sm text-white/70">
              <MapPin className="size-4" aria-hidden /> {settings.address}
            </p>
          </div>
        </div>
      </section>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
