/**
 * Search-engine helpers: the public origin, and schema.org JSON-LD builders.
 *
 * Keep the builders pure (no database or request access) so tests can call them
 * directly and every page documents the same business in the same words.
 */
import type { PropertyDetail, PublicProperty, PublicSettings, ReviewDto } from "./api";
import type { Post } from "@/content/blog";
import { formatBDT } from "./pricing";

/** The public origin, without a trailing slash. `www` redirects to the bare domain. */
// The bare domain is the main address (www redirects to it), so a leftover `www.` in the
// environment is dropped: canonical tags and the sitemap must never point at a redirect.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")
  .replace(/\/+$/, "")
  .replace("://www.lakeviewstay.space", "://lakeviewstay.space");

export const absoluteUrl = (path = "/") => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const BUSINESS_ID = `${SITE_URL}/#business`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

export type JsonLd = Record<string, unknown>;

/** One-line text, cut at a word boundary, for meta descriptions and JSON-LD. */
export function clamp(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("."), cut.lastIndexOf(","));
  return `${cut.slice(0, at > max * 0.6 ? at : max - 1).trimEnd()}…`;
}

/** The street address stays private until a booking is confirmed, so only the area is published. */
export function postalAddress(area?: string, city?: string): JsonLd {
  return {
    "@type": "PostalAddress",
    addressLocality: area?.trim() || "Uttara",
    addressRegion: city?.trim() || "Dhaka",
    addressCountry: "BD",
  };
}

function socialProfiles(s: PublicSettings): string[] {
  return [s.facebookUrl, s.instagramUrl].map((x) => x.trim()).filter(Boolean);
}

export function averageRating(reviews: ReviewDto[]): { value: number; count: number } | null {
  if (!reviews.length) return null;
  const value = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  return { value: Math.round(value * 10) / 10, count: reviews.length };
}

/** The brand: one Organization node, referenced by `@id` everywhere else. */
export function organizationJsonLd(s: PublicSettings): JsonLd {
  const sameAs = socialProfiles(s);
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: s.businessName || "Lakeview Stay",
    url: SITE_URL,
    logo: absoluteUrl("/icon.png"),
    image: absoluteUrl("/opengraph-image.png"),
    ...(s.email ? { email: s.email } : {}),
    ...(s.phone ? { telephone: s.phone } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

/** The business itself, for local search ("apartment in Uttara"). */
export function lodgingBusinessJsonLd(
  s: PublicSettings,
  opts: { priceRange?: string; rating?: { value: number; count: number } | null; rooms?: number } = {},
): JsonLd {
  return {
    "@type": "LodgingBusiness",
    "@id": BUSINESS_ID,
    name: s.businessName || "Lakeview Stay",
    url: SITE_URL,
    image: absoluteUrl("/opengraph-image.png"),
    ...(s.phone ? { telephone: s.phone } : {}),
    ...(s.email ? { email: s.email } : {}),
    ...(opts.priceRange ? { priceRange: opts.priceRange } : {}),
    address: postalAddress(),
    areaServed: ["Uttara", "Dhaka", "Bangladesh"],
    checkinTime: "13:00",
    checkoutTime: "11:00",
    ...(opts.rooms ? { numberOfRooms: opts.rooms } : {}),
    ...(opts.rating
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: opts.rating.value,
            reviewCount: opts.rating.count,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    parentOrganization: { "@id": ORGANIZATION_ID },
  };
}

export function websiteJsonLd(s: PublicSettings): JsonLd {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    url: SITE_URL,
    name: s.businessName || "Lakeview Stay",
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID },
  };
}

export function webPageJsonLd(opts: { path: string; name: string; description: string; image?: string }): JsonLd {
  return {
    "@type": "WebPage",
    "@id": `${absoluteUrl(opts.path)}#webpage`,
    url: absoluteUrl(opts.path),
    name: opts.name,
    description: opts.description,
    inLanguage: "en",
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": BUSINESS_ID },
    primaryImageOfPage: opts.image ? { "@type": "ImageObject", url: opts.image } : undefined,
  };
}

export function breadcrumbJsonLd(crumbs: { name: string; path: string }[]): JsonLd {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  };
}

export function faqJsonLd(faqs: { q: string; a: string }[]): JsonLd {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/** The apartments on the home and listing pages. */
export function itemListJsonLd(properties: PublicProperty[], opts: { name?: string } = {}): JsonLd {
  const live = properties.filter((p) => !p.isPlaceholder);
  return {
    "@type": "ItemList",
    name: opts.name || "Furnished apartments in Uttara, Dhaka",
    numberOfItems: live.length,
    itemListElement: live.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: p.name,
      url: absoluteUrl(`/properties/${p.slug}`),
    })),
  };
}

function propertyRating(reviews: ReviewDto[]): { value: number; count: number } | null {
  return averageRating(reviews);
}

/** One apartment, as a place you can rent and as a vacation rental. */
export function apartmentJsonLd(p: PropertyDetail): JsonLd {
  const url = absoluteUrl(`/properties/${p.slug}`);
  const images = p.images.map((i) => new URL(i.url, `${SITE_URL}/`).toString()).slice(0, 8);
  const amenities = p.amenities.map((a) => ({ "@type": "LocationFeatureSpecification", name: a.name, value: true }));
  // Google's vacation-rental rules need the guest count as `value` (maxValue alone is "missing value").
  const occupancy = { "@type": "QuantitativeValue", value: p.maxGuests, maxValue: p.maxGuests };
  // ISO 8601 times in Dhaka (UTC+6), as Google expects.
  const time = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? `${t}:00+06:00` : t);
  const floorSize = p.sizeSqft ? { "@type": "QuantitativeValue", value: p.sizeSqft, unitCode: "FTK" } : undefined;
  const rating = propertyRating(p.reviews);
  const price = Number(p.nightlyPrice);
  return {
    "@type": ["Apartment", "VacationRental"],
    "@id": `${url}#apartment`,
    additionalType: "Apartment",
    name: p.name,
    description: clamp(p.summary || p.description || `Furnished apartment in ${p.area}, ${p.city}.`, 500),
    url,
    identifier: p.id,
    ...(images.length ? { image: images } : {}),
    // Area only: the street address is shared after a booking is confirmed (Uttara is postcode 1230).
    address: { ...postalAddress(p.area, p.city), ...(/uttara/i.test(p.area) ? { postalCode: "1230" } : {}) },
    ...(p.latitude != null && p.longitude != null
      ? { geo: { "@type": "GeoCoordinates", latitude: p.latitude, longitude: p.longitude } }
      : {}),
    numberOfRooms: p.bedrooms,
    numberOfBedrooms: p.bedrooms,
    numberOfBathroomsTotal: p.bathrooms,
    ...(floorSize ? { floorSize } : {}),
    occupancy,
    containsPlace: {
      "@type": "Accommodation",
      additionalType: "EntirePlace",
      occupancy,
      ...(p.beds > 0 ? { bed: { "@type": "BedDetails", numberOfBeds: p.beds } } : {}),
      numberOfBedrooms: p.bedrooms,
      numberOfBathroomsTotal: p.bathrooms,
      ...(floorSize ? { floorSize } : {}),
      amenityFeature: amenities,
    },
    checkinTime: time(p.checkInTime),
    checkoutTime: time(p.checkOutTime),
    knowsLanguage: ["en", "bn"],
    priceRange: `${formatBDT(price)} per night`,
    offers: {
      "@type": "Offer",
      url: `${url}#book`,
      price,
      priceCurrency: p.currency || "BDT",
      availability: "https://schema.org/InStock",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price,
        priceCurrency: p.currency || "BDT",
        unitCode: "DAY",
      },
    },
    provider: { "@id": BUSINESS_ID },
    ...(rating
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: rating.value,
            reviewCount: rating.count,
            bestRating: 5,
            worstRating: 1,
          },
          review: p.reviews.slice(0, 5).map((r) => ({
            "@type": "Review",
            author: { "@type": "Person", name: r.guestName },
            datePublished: r.createdAt.slice(0, 10),
            reviewBody: r.comment,
            reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
          })),
        }
      : {}),
  };
}

export function blogPostingJsonLd(post: Post, s: PublicSettings): JsonLd {
  const url = absoluteUrl(`/blog/${post.slug}`);
  const owner = { "@type": "Organization", "@id": ORGANIZATION_ID, name: s.businessName || "Lakeview Stay", url: SITE_URL };
  return {
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    headline: post.title,
    description: post.description,
    image: absoluteUrl(post.cover.src),
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    inLanguage: "en",
    mainEntityOfPage: url,
    author: owner,
    publisher: owner,
  };
}
