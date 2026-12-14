import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BusFront,
  Clock,
  MapPin,
  MessageCircle,
  Plane,
  ShoppingBag,
  Trees,
  Utensils,
} from "lucide-react";
import { JsonLd } from "@/components/site/JsonLd";
import { shortLocation } from "@/components/site/PropertyCard";
import { PropertyPhoto } from "@/components/site/PropertyPhoto";
import { getPublicProperties } from "@/lib/catalog";
import { formatBDT } from "@/lib/pricing";
import { absoluteUrl, breadcrumbJsonLd, clamp, faqJsonLd, webPageJsonLd } from "@/lib/seo";
import { getSettings, whatsappLink } from "@/lib/settings";

const TITLE = "Where to Stay in Uttara, Dhaka — A Local Area Guide";
const DESCRIPTION =
  "Planning a stay in Uttara, Dhaka? A local guide to the sectors, the airport, Metro Line 6, food and transport — plus two furnished apartments you can book direct.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "where to stay in Uttara",
    "Uttara Dhaka guide",
    "Airbnb Uttara",
    "apartment for stay in Uttara",
    "hotel alternative Uttara Dhaka",
    "Uttara Sector 3",
    "Uttara Sector 10",
    "stay near Dhaka airport",
    "furnished apartment Uttara",
  ],
  alternates: { canonical: "/uttara" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/uttara",
    type: "article",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Uttara, Dhaka — where to stay" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/opengraph-image.png"] },
};

const SECTIONS = [
  { id: "why", label: "Why Uttara", hint: "The short answer" },
  { id: "sectors", label: "Sectors", hint: "Know the area by number" },
  { id: "journey", label: "Your arrival", hint: "From landing to check-in" },
  { id: "getting-around", label: "Getting around", hint: "Airport, metro, city" },
  { id: "apartments", label: "Stays", hint: "Make yourself at home" },
  { id: "tips", label: "Good to know", hint: "Before you arrive" },
];

const SECTORS = [
  { n: "03", t: "Sector 3", tag: "Lakeside and green", ours: true,
    d: "Our lakeside apartment is here. Tree-lined walking paths, quieter streets and a short ride to the airport. Good for families, couples and anyone who wants an evening walk without traffic." },
  { n: "10", t: "Sector 10", tag: "Residential and roomy", ours: true,
    d: "Our second apartment is here, in a calm family neighbourhood with shops and restaurants nearby. A practical base if you want more space and easy access to the airport road." },
  { n: "07", t: "Sector 7 & the airport road", tag: "Busy and convenient", ours: false,
    d: "The busiest commercial strip in Uttara: restaurants, banks, shops and the airport road. Convenient for errands and eating out, noisier for sleeping." },
  { n: "4·6·11", t: "Sectors 4, 6 and 11", tag: "Everyday Uttara", ours: false,
    d: "Mostly residential, with parks, schools and local markets. Handy if you are visiting family or need a longer stay close to everyday amenities." },
];

const JOURNEY = [
  { t: "Land at Shahjalal", d: "Ride-hailing apps, taxis and CNGs wait at the terminal. Send us your flight and we can help arrange a pickup." },
  { t: "A short ride north", d: "Uttara is the closest district to the airport: typically 10–25 minutes to either apartment." },
  { t: "Your arrival details", d: "12 hours before check-in we email the address, map pin, entry instructions and Wi-Fi." },
  { t: "Check in from 1 PM", d: "Settle in. Questions, an early arrival or a late flight — message the owners directly on WhatsApp." },
  { t: "Into the city by metro", d: "Metro Line 6 runs from Uttara to Agargaon, Farmgate and Motijheel, above the traffic." },
  { t: "Check out by 11 AM", d: "A reminder arrives the evening before. Leave the keys as described and you're done." },
];

const TIMES = [
  { icon: Plane, to: "Shahjalal International Airport", time: "10–25 min", how: "by car or CNG" },
  { icon: BusFront, to: "Uttara metro stations", time: "5–15 min", how: "by rickshaw or ride-hailing" },
  { icon: MapPin, to: "Gulshan / Banani", time: "30–50 min", how: "by car, depending on traffic" },
  { icon: ArrowRight, to: "Farmgate / Motijheel", time: "35–60 min", how: "by car, faster by metro" },
];

const FAQS = [
  {
    q: "Is Uttara a good area to stay in Dhaka?",
    a: "Yes. Uttara is a planned residential district in north Dhaka with wide roads, parks and a lake, and it is the closest part of the city to Hazrat Shahjalal International Airport. It suits families, business travellers and anyone who wants a calmer base than central Dhaka.",
  },
  {
    q: "How far is Uttara from Dhaka airport?",
    a: "Both of our apartments are in Uttara, roughly 10–25 minutes by car or CNG from Hazrat Shahjalal International Airport depending on traffic. Allow extra time in the morning and evening peak.",
  },
  {
    q: "Can I get to central Dhaka from Uttara?",
    a: "Yes. Dhaka Metro Line 6 runs through Uttara with stations at Uttara North, Uttara Center and Uttara South, connecting to Agargaon, Farmgate and Motijheel. Ride-hailing apps and CNGs are easy to find, and the airport railway station is nearby.",
  },
  {
    q: "What is there to eat near the apartments?",
    a: "Both sectors have local restaurants, bakeries, cafés and grocery shops within walking distance. Sector 7 and the airport road have a wider choice of restaurants, and food delivery apps cover Uttara.",
  },
  {
    q: "Do I need a car in Uttara?",
    a: "Not necessarily. Ride-hailing apps, CNGs and rickshaws are widely available, and the metro is a short ride away. If you are arriving with luggage or travelling with family, a car or airport pickup is more comfortable.",
  },
  {
    q: "Is Uttara safe for families and solo travellers?",
    a: "Uttara is a residential area and generally calm, with 24/7 security in many buildings. As anywhere in Dhaka, keep normal city precautions, use trusted ride-hailing apps at night and ask us if you want advice on the immediate area.",
  },
];

export default async function UttaraGuidePage() {
  const [properties, settings] = await Promise.all([getPublicProperties(), getSettings()]);
  const live = properties.filter((p) => !p.isPlaceholder);
  const wa = whatsappLink(settings.whatsapp, "Hello Lakeview Stay, I'd like help choosing an apartment in Uttara.");
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      webPageJsonLd({
        path: "/uttara",
        name: TITLE,
        description: DESCRIPTION,
        image: absoluteUrl("/opengraph-image.png"),
      }),
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Uttara guide", path: "/uttara" },
      ]),
      {
        "@type": "Article",
        headline: TITLE,
        description: DESCRIPTION,
        inLanguage: "en",
        mainEntityOfPage: { "@id": absoluteUrl("/uttara") },
        author: { "@type": "Organization", name: settings.businessName || "Lakeview Stay" },
        publisher: { "@type": "Organization", name: settings.businessName || "Lakeview Stay" },
        about: ["Uttara", "Dhaka", "Bangladesh"].map((name) => ({ "@type": "Place", name })),
      },
      faqJsonLd(FAQS),
    ],
  };

  return (
    <div>
      {/* Hero: a big rounded photo panel */}
      <section className="relative isolate mx-3 mt-3 flex min-h-[78vh] items-end overflow-hidden rounded-[2.5rem] bg-charcoal text-white sm:mx-5">
        <PropertyPhoto
          src="/guide/uttara-street.webp"
          alt="Uttara's main road at dusk beside the BNS Center, with buses, a CNG and the footbridge under a sunset sky"
          sizes="100vw"
          priority
          className="-z-10 object-[center_60%]"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-charcoal/90 via-charcoal/35 to-transparent" aria-hidden />
        <div className="container-page pb-16 pt-24 md:pb-24">
          <nav aria-label="Breadcrumb" className="text-sm text-white/60">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li><Link href="/" className="hover:text-white">Home</Link></li>
              <li aria-hidden>/</li>
              <li aria-current="page" className="text-white/90">Uttara guide</li>
            </ol>
          </nav>
          <p className="mt-6 text-xs font-bold uppercase tracking-[.22em] text-white/75">Uttara · Dhaka · Bangladesh</p>
          <h1 className="mt-4 max-w-4xl text-5xl font-extrabold leading-[0.95] md:text-7xl">
            Meet Uttara.
            <span className="accent mt-1 block font-normal text-white/90">Stay easy.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/75">
            Where to stay in Uttara, Dhaka — a local guide to the sectors, the airport, Metro Line 6 and our two furnished
            apartments you can book direct.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="#apartments" className="btn btn-primary">
              Explore the stays <ArrowRight className="size-4" aria-hidden />
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn glass-dark">
                <MessageCircle className="size-4" aria-hidden /> Ask us on WhatsApp
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Four ways to know the area */}
      <section aria-label="Uttara at a glance" className="container-page relative z-10 -mt-8">
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { icon: Trees, t: "Lakeside", d: "Green paths, a quiet lake" },
            { icon: Plane, t: "The airport", d: "10–25 minutes away" },
            { icon: BusFront, t: "Metro Line 6", d: "Above the traffic" },
            { icon: ShoppingBag, t: "Everyday life", d: "Food, shops and cafés" },
          ].map(({ icon: Icon, t, d }) => (
            <li key={t} className="rounded-3xl border border-line bg-white p-5 shadow-[0_18px_40px_-28px_rgb(32_32_32/.45)]">
              <Icon className="size-5 text-brand" aria-hidden />
              <p className="mt-4 font-display text-lg font-bold leading-tight">{t}</p>
              <p className="mt-1 text-sm text-slate">{d}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Ways in */}
      <section className="container-page py-20 md:py-28" aria-labelledby="ways-h">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-end">
          <div>
            <p className="eyebrow">Follow your curiosity</p>
            <h2 id="ways-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-6xl">
              One place.
              <span className="accent block font-normal text-brand">So many ways in.</span>
            </h2>
          </div>
          <p className="max-w-xl text-lg leading-relaxed text-charcoal/70">
            Your Uttara, your way. Calm sectors, an airport on the doorstep and a metro into the city. Choose where to begin.
          </p>
        </div>
        <nav aria-label="On this page" className="mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-line bg-line md:grid-cols-3">
          {SECTIONS.map((x, i) => (
            <a key={x.id} href={`#${x.id}`} className="group flex min-h-36 flex-col justify-between bg-ivory p-5 transition-colors hover:bg-white md:p-7">
              <span className="flex items-start justify-between text-sm text-slate">
                <span className="tabular-nums">0{i + 1}</span>
                <ArrowUpRight className="size-5 text-charcoal/30 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand" aria-hidden />
              </span>
              <span>
                <span className="block font-display text-xl font-bold md:text-2xl">{x.label}</span>
                <span className="mt-1 block text-sm text-slate">{x.hint}</span>
              </span>
            </a>
          ))}
        </nav>
      </section>

      {/* Why */}
      <section id="why" aria-labelledby="why-h" className="scroll-mt-28 border-y border-line bg-white">
        <div className="container-page grid gap-10 py-20 md:py-28 lg:grid-cols-2">
          <div>
            <p className="eyebrow">The short answer</p>
            <h2 id="why-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">
              Why stay in Uttara?
              <span className="accent mt-2 block font-normal text-brand">Space to breathe, close to everything.</span>
            </h2>
          </div>
          <div className="space-y-5 text-lg leading-relaxed text-charcoal/75">
            <p>
              Uttara is a planned residential area in the north of Dhaka, built around sectors rather than the dense lanes of older
              parts of the city. That means wider roads, more trees, parks and a lake — and a noticeably calmer pace than Gulshan,
              Banani or Motijheel.
            </p>
            <p>
              It is the closest part of Dhaka to Hazrat Shahjalal International Airport, so late arrivals and early departures are
              much less stressful, and Dhaka Metro Line 6 gives you a fast, traffic-proof route into the city centre.
            </p>
            <p>
              Looking for an Airbnb in Uttara? Most of what you will find are apartments rather than hotels. Lakeview Stay is a
              direct-booking alternative: two fully furnished flats, run by the owners, with clear prices in BDT and no platform
              guest service fee added by us.
            </p>
          </div>
        </div>
      </section>

      {/* Sectors */}
      <section id="sectors" aria-labelledby="sectors-h" className="scroll-mt-28 py-20 md:py-28">
        <div className="container-page flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow">Living neighbourhoods</p>
            <h2 id="sectors-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">Find your sector.</h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-charcoal/70">
              Uttara is divided into numbered sectors. The number tells you a lot about the feel of the street, how close you are
              to the airport and how easy it is to find food and transport.
            </p>
          </div>
          <p className="text-sm text-slate">Swipe to explore →</p>
        </div>
        <ul className="container-page mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SECTORS.map((x) => (
            <li
              key={x.t}
              className={`flex min-h-[22rem] w-[82%] shrink-0 snap-start flex-col justify-between rounded-[2rem] p-7 sm:w-[46%] lg:w-[calc(25%-0.75rem)] ${
                x.ours ? "bg-charcoal text-white" : "border border-line bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <span className={`font-display text-6xl font-extrabold leading-none ${x.ours ? "text-white" : "text-charcoal/15"}`}>{x.n}</span>
                {x.ours && <span className="rounded-full bg-brand px-3 py-1 text-xs font-semibold">Our apartment</span>}
              </div>
              <div>
                <p className={`text-xs font-bold uppercase tracking-[.16em] ${x.ours ? "text-white/60" : "text-brand"}`}>{x.tag}</p>
                <h3 className="mt-2 font-display text-2xl font-bold">{x.t}</h3>
                <p className={`mt-3 text-sm leading-relaxed ${x.ours ? "text-white/70" : "text-charcoal/65"}`}>{x.d}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Journey */}
      <section id="journey" aria-labelledby="journey-h" className="scroll-mt-28 bg-ivory-deep py-20 md:py-28">
        <div className="container-page grid gap-12 lg:grid-cols-[1fr_1.3fr]">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <p className="eyebrow">The arrival journey</p>
            <h2 id="journey-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">
              A stay worth
              <span className="accent block font-normal text-brand">unfolding.</span>
            </h2>
            <p className="mt-5 max-w-md leading-relaxed text-charcoal/70">
              Every stop, from the runway to your front door and back. We send what you need, when you need it.
            </p>
          </div>
          <ol className="relative space-y-4 before:absolute before:bottom-6 before:left-[1.4rem] before:top-6 before:w-px before:bg-charcoal/15">
            {JOURNEY.map((x, i) => (
              <li key={x.t} className="relative flex gap-5 rounded-3xl bg-white/70 p-5 md:p-6">
                <span className="relative z-10 grid size-12 shrink-0 place-items-center rounded-full bg-charcoal font-display text-sm font-bold text-white ring-4 ring-ivory-deep">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>
                  <span className="block font-display text-lg font-bold">{x.t}</span>
                  <span className="mt-1 block leading-relaxed text-charcoal/65">{x.d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Getting around */}
      <section id="getting-around" aria-labelledby="getting-h" className="scroll-mt-28 py-20 md:py-28">
        <div className="container-page">
          <p className="eyebrow">Getting around</p>
          <h2 id="getting-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">Moments in motion.</h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-charcoal/70">
            Ride-hailing apps and CNGs cover the sectors, rickshaws are handy for short hops, and both apartments have parking if
            you are driving.
          </p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TIMES.map(({ icon: Icon, to, time, how }) => (
              <li key={to} className="flex flex-col justify-between gap-8 rounded-[2rem] border border-line bg-white p-6">
                <span className="flex items-center justify-between">
                  <Icon className="size-5 text-brand" aria-hidden />
                  <span className="rounded-full bg-ivory px-3 py-1 text-xs font-semibold tabular-nums">{time}</span>
                </span>
                <span>
                  <span className="block font-display text-lg font-bold leading-snug">{to}</span>
                  <span className="mt-1 block text-sm text-slate">{how}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate">Journey times are estimates and vary with traffic. Allow extra time during morning and evening peaks.</p>
        </div>
      </section>

      {/* Stays */}
      <section id="apartments" aria-labelledby="apartments-h" className="scroll-mt-28 bg-charcoal py-20 text-white md:py-28">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.18em] text-white/60">Where to stay</p>
              <h2 id="apartments-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">
                Find your place
                <span className="accent block font-normal text-white/85">in Uttara.</span>
              </h2>
            </div>
            <Link href="/properties" className="btn glass-dark">
              All apartments <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {live.map((p) => {
              const img = p.images[0];
              return (
                <article key={p.id} className="group relative isolate flex min-h-[30rem] flex-col justify-end overflow-hidden rounded-[2rem] bg-white/5">
                  <PropertyPhoto src={img?.url} alt={img?.alt || p.name} sizes="(min-width:768px) 50vw, 100vw" className="-z-10 transition-transform duration-700 group-hover:scale-[1.04]" />
                  <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/35 to-transparent" aria-hidden />
                  <div className="p-6 md:p-8">
                    <p className="text-xs font-bold uppercase tracking-[.16em] text-white/70">{shortLocation(p)}</p>
                    <h3 className="mt-2 font-display text-3xl font-bold">
                      <Link href={`/properties/${p.slug}`} className="after:absolute after:inset-0">{p.name}</Link>
                    </h3>
                    <p className="mt-3 max-w-md text-sm leading-relaxed text-white/75">{clamp(p.summary || p.description, 160)}</p>
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                      <p className="text-sm text-white/70">
                        {p.bedrooms} bedrooms · up to {p.maxGuests} guests ·{" "}
                        <span className="font-semibold text-white">{formatBDT(Number(p.nightlyPrice))}</span> / night
                      </p>
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                        Explore this stay <ArrowUpRight className="size-4" aria-hidden />
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Tips */}
      <section id="tips" aria-labelledby="tips-h" className="scroll-mt-28 py-20 md:py-28">
        <div className="container-page">
          <p className="eyebrow">Good to know</p>
          <h2 id="tips-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">Before you arrive.</h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Clock, t: "Plan around traffic", d: "Morning and evening peaks are slow. Build extra time into airport runs and meetings." },
              { icon: BadgeCheck, t: "Carry small cash", d: "Rickshaws and small shops may not take cards. Keep some taka for short trips." },
              { icon: Utensils, t: "Eat local and early", d: "Many restaurants close by late evening. Ask us for nearby favourites." },
              { icon: MapPin, t: "Share the pin", d: "Dhaka addresses can be confusing. Use the map pin we send before check-in." },
            ].map(({ icon: Icon, t, d }) => (
              <li key={t} className="rounded-[2rem] border border-line bg-white p-6">
                <span className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="mt-6 block font-display text-lg font-bold">{t}</span>
                <span className="mt-1 block text-sm leading-relaxed text-charcoal/65">{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" aria-labelledby="faq-h" className="scroll-mt-28 border-t border-line bg-white py-20 md:py-28">
        <div className="container-page grid gap-10 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <p className="eyebrow">Questions</p>
            <h2 id="faq-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-5xl">Uttara stay FAQ</h2>
          </div>
          <div className="divide-y divide-line border-y border-line">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-5 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-lg font-semibold">
                  {f.q}
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border border-line text-lg transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-3 max-w-3xl leading-relaxed text-charcoal/75">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* About */}
      <section aria-labelledby="about-h" className="bg-ivory py-20 md:py-28">
        <div className="container-page grid gap-10 lg:grid-cols-2 lg:items-end">
          <div>
            <p className="eyebrow">About this guide</p>
            <h2 id="about-h" className="mt-3 text-4xl font-extrabold leading-[1.02] md:text-6xl">
              A place is more
              <span className="accent block font-normal text-brand">than its address.</span>
            </h2>
          </div>
          <div>
            <p className="text-lg leading-relaxed text-charcoal/70">
              Written by the owners of Lakeview Stay, who live and host in Uttara. Book direct: no platform guest service fee from
              us, clear BDT prices, a personal confirmation and a live Airbnb-synced calendar.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/properties" className="btn btn-dark">Check availability <ArrowRight className="size-4" aria-hidden /></Link>
              <Link href="/reviews" className="btn btn-ghost">Read guest reviews</Link>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                  <MessageCircle className="size-4" aria-hidden /> WhatsApp us
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      <JsonLd data={ld} />
    </div>
  );
}
