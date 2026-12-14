import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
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
  { id: "why", label: "Why Uttara" },
  { id: "sectors", label: "Choosing a sector" },
  { id: "getting-around", label: "Getting around" },
  { id: "apartments", label: "Our apartments" },
  { id: "tips", label: "Practical tips" },
  { id: "faq", label: "FAQ" },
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
      <section className="border-b border-line bg-ivory">
        <div className="container-page py-12 md:py-20">
          <nav aria-label="Breadcrumb" className="text-sm text-slate">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li><Link href="/" className="hover:text-charcoal">Home</Link></li>
              <li aria-hidden>/</li>
              <li aria-current="page" className="font-medium text-charcoal">Uttara guide</li>
            </ol>
          </nav>
          <p className="eyebrow mt-8">Local guide · Uttara, Dhaka</p>
          <h1 className="mt-3 max-w-4xl text-4xl font-extrabold leading-[1.02] md:text-6xl">
            Where to stay in <span className="accent font-normal text-brand">Uttara, Dhaka</span>
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-charcoal/70">
            A practical guide to Dhaka&apos;s green northern district: which sector suits your trip, how to reach the airport and the
            city, and how to choose between our two furnished apartments.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/properties" className="btn btn-dark">
              See both apartments <ArrowRight className="size-4" aria-hidden />
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                <MessageCircle className="size-4" aria-hidden /> Ask us on WhatsApp
              </a>
            )}
          </div>
          <nav aria-label="On this page" className="mt-10 flex flex-wrap gap-2">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line bg-white px-3 py-1.5 text-sm text-charcoal/70 hover:border-brand hover:text-brand">
                {s.label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <div className="container-page grid gap-12 py-12 md:py-16 lg:grid-cols-[1fr_300px]">
        <div className="space-y-14">
          <section id="why" aria-labelledby="why-h" className="scroll-mt-24">
            <p className="eyebrow">The short answer</p>
            <h2 id="why-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Why stay in Uttara?</h2>
            <div className="mt-5 space-y-4 leading-relaxed text-charcoal/75">
              <p>
                Uttara is a planned residential area in the north of Dhaka, built around sectors rather than the dense lanes of older
                parts of the city. That means wider roads, more trees, parks and a lake — and a noticeably calmer pace than Gulshan,
                Banani or Motijheel.
              </p>
              <p>
                For visitors it has two big advantages. First, it is the closest part of Dhaka to Hazrat Shahjalal International
                Airport, so late arrivals and early departures are much less stressful. Second, Dhaka Metro Line 6 runs through Uttara,
                giving you a fast, traffic-proof route into the city centre.
              </p>
              <p>
                If you are looking for an Airbnb in Uttara, most of what you will find are apartments rather than hotels. Lakeview Stay
                is a direct-booking alternative: two fully furnished flats, run by the owners, with clear prices in BDT and no platform
                guest service fee added by us.
              </p>
            </div>
            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              {[
                { icon: Plane, t: "Closest district to the airport", d: "Typically 10–25 minutes by car or CNG to the terminals." },
                { icon: BusFront, t: "Metro Line 6", d: "Uttara North, Center and South stations connect to Agargaon, Farmgate and Motijheel." },
                { icon: Trees, t: "Space to breathe", d: "Lakes, parks and wide footpaths instead of packed city lanes." },
                { icon: ShoppingBag, t: "Everyday essentials", d: "Groceries, pharmacies, bakeries and cafés within walking distance." },
              ].map(({ icon: Icon, t, d }) => (
                <div key={t} className="rounded-2xl border border-line bg-white p-5">
                  <Icon className="size-5 text-brand" aria-hidden />
                  <h3 className="mt-3 font-semibold">{t}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-charcoal/65">{d}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="sectors" aria-labelledby="sectors-h" className="scroll-mt-24">
            <p className="eyebrow">Neighbourhoods</p>
            <h2 id="sectors-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Choosing a sector</h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-charcoal/75">
              Uttara is divided into numbered sectors. You do not need to memorise them — but the sector tells you a lot about the
              feel of the street, how close you are to the airport and how easy it is to find food and transport.
            </p>
            <dl className="mt-7 space-y-4">
              {[
                {
                  t: "Sector 3 — lakeside and green",
                  d: "Our lakeside apartment is here. Tree-lined walking paths, quieter streets and a short ride to the airport. Good for families, couples and anyone who wants an evening walk without traffic.",
                },
                {
                  t: "Sector 10 — residential and roomy",
                  d: "Our second apartment is here, in a calm family neighbourhood with shops and restaurants nearby. A practical base if you want more space and easy access to the airport road.",
                },
                {
                  t: "Sector 7 and the airport road",
                  d: "The busiest commercial strip in Uttara: restaurants, banks, shops and the airport road. Convenient for errands and eating out, noisier for sleeping.",
                },
                {
                  t: "Sector 4, 6 and 11",
                  d: "Mostly residential, with parks, schools and local markets. Handy if you are visiting family or need a longer stay close to everyday amenities.",
                },
              ].map((x) => (
                <div key={x.t} className="rounded-2xl border border-line bg-white p-6">
                  <dt className="font-display text-lg font-bold">{x.t}</dt>
                  <dd className="mt-2 leading-relaxed text-charcoal/70">{x.d}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section id="getting-around" aria-labelledby="getting-h" className="scroll-mt-24">
            <p className="eyebrow">Transport</p>
            <h2 id="getting-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Getting around from Uttara</h2>
            <div className="mt-5 space-y-4 leading-relaxed text-charcoal/75">
              <p>
                <strong className="text-charcoal">From the airport.</strong> Hazrat Shahjalal International Airport is a short drive
                south of Uttara. Ride-hailing apps, taxis and CNGs are available at the terminal; we can also help arrange an airport
                pickup if you tell us your flight details before arrival.
              </p>
              <p>
                <strong className="text-charcoal">Into the city.</strong> Metro Line 6 is the quickest way to skip Dhaka traffic. From
                Uttara you can ride south to Agargaon, Farmgate and Motijheel, changing where needed for Gulshan, Banani and the
                diplomatic zone.
              </p>
              <p>
                <strong className="text-charcoal">Everyday trips.</strong> Ride-hailing apps and CNGs cover the sectors, and rickshaws
                are useful for short hops. If you are staying a while, ask us about parking — both apartments have parking available.
              </p>
            </div>
            <div className="mt-7 overflow-hidden rounded-2xl border border-line">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">Typical journey times from Uttara</caption>
                <thead className="bg-charcoal text-white">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">Destination</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Typical time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-white">
                  {[
                    ["Shahjalal International Airport", "10–25 min by car or CNG"],
                    ["Uttara metro stations", "5–15 min by rickshaw or ride-hailing"],
                    ["Gulshan / Banani", "30–50 min by car, depending on traffic"],
                    ["Farmgate / Motijheel", "35–60 min by car, faster by metro"],
                  ].map(([d, t]) => (
                    <tr key={d}>
                      <th scope="row" className="px-4 py-3 font-medium text-charcoal">{d}</th>
                      <td className="px-4 py-3 text-charcoal/70">{t}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate">Journey times are estimates and vary with traffic. Allow extra time during morning and evening peaks.</p>
          </section>

          <section id="apartments" aria-labelledby="apartments-h" className="scroll-mt-24">
            <p className="eyebrow">Where to stay</p>
            <h2 id="apartments-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Our apartments in Uttara</h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-charcoal/75">
              Both are fully furnished, with air conditioning, a full kitchen, fast Wi-Fi and space to work. Choose the one that fits
              your trip — or send us a message and we will help you decide.
            </p>
            <div className="mt-7 grid gap-5">
              {live.map((p) => (
                <article key={p.id} className="grid gap-5 rounded-3xl border border-line bg-white p-6 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div>
                    <p className="text-sm font-medium text-brand">{shortLocation(p)}</p>
                    <h3 className="mt-1 text-xl font-bold">
                      <Link href={`/properties/${p.slug}`} className="underline-offset-4 hover:underline">{p.name}</Link>
                    </h3>
                    <p className="mt-2 max-w-xl leading-relaxed text-charcoal/70">{clamp(p.summary || p.description, 220)}</p>
                    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-charcoal/65">
                      <li>{p.bedrooms} bedroom{p.bedrooms === 1 ? "" : "s"}</li>
                      <li>{p.bathrooms} bathroom{p.bathrooms === 1 ? "" : "s"}</li>
                      <li>Up to {p.maxGuests} guests</li>
                      <li>Check-in {p.checkInTime} · check-out {p.checkOutTime}</li>
                    </ul>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-sm text-slate">from</p>
                    <p className="text-2xl font-extrabold">{formatBDT(Number(p.nightlyPrice))}<span className="text-sm font-normal text-slate"> / night</span></p>
                    <Link href={`/properties/${p.slug}`} className="btn btn-primary btn-sm mt-3">
                      View apartment
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section id="tips" aria-labelledby="tips-h" className="scroll-mt-24">
            <p className="eyebrow">Before you arrive</p>
            <h2 id="tips-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Practical tips for staying in Uttara</h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2">
              {[
                { icon: Clock, t: "Plan around traffic", d: "Morning and evening peaks are slow. Build extra time into airport runs and meetings." },
                { icon: BadgeCheck, t: "Carry small cash", d: "Rickshaws and small shops may not take cards. Keep some taka for short trips." },
                { icon: Utensils, t: "Eat local and early", d: "Many restaurants serve lunch from early afternoon and close by late evening. Ask us for nearby favourites." },
                { icon: MapPin, t: "Share the pin, not just the name", d: "Dhaka addresses can be confusing. Use the map pin we send after confirmation for a smooth arrival." },
              ].map(({ icon: Icon, t, d }) => (
                <li key={t} className="flex gap-4 rounded-2xl border border-line bg-white p-5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span>
                    <span className="block font-semibold">{t}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-charcoal/65">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section id="faq" aria-labelledby="faq-h" className="scroll-mt-24">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-h" className="mt-2 text-3xl font-extrabold md:text-4xl">Uttara stay FAQ</h2>
            <div className="mt-6 divide-y divide-line rounded-3xl border border-line bg-white">
              {FAQS.map((f) => (
                <details key={f.q} className="group px-6 py-5 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display font-semibold">
                    {f.q}
                  </summary>
                  <p className="mt-3 max-w-3xl leading-relaxed text-charcoal/75">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl bg-charcoal p-6 text-white/80">
            <p className="font-display text-lg font-bold text-white">Book direct with the owner</p>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              No platform guest service fee from us. Clear BDT prices, a personal confirmation and the full address after payment.
            </p>
            <Link href="/properties" className="btn btn-primary btn-sm mt-5 w-full justify-center">Check availability</Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-2 flex items-center justify-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm hover:bg-white/10">
                <MessageCircle className="size-4" aria-hidden /> WhatsApp us
              </a>
            )}
          </div>
          <div className="rounded-3xl border border-line bg-white p-6">
            <p className="font-display font-bold">At a glance</p>
            <ul className="mt-3 space-y-2 text-sm text-charcoal/70">
              <li>2 furnished apartments</li>
              <li>Sector 3 and Sector 10</li>
              <li>Up to 6 guests each</li>
              <li>10–25 min to the airport</li>
              <li>Metro Line 6 nearby</li>
              <li>Live Airbnb-synced calendar</li>
            </ul>
            <Link href="/reviews" className="mt-4 inline-flex text-sm font-medium text-brand underline-offset-4 hover:underline">
              Read guest reviews
            </Link>
          </div>
        </aside>
      </div>

      <JsonLd data={ld} />
    </div>
  );
}
