import { describe, expect, it } from "vitest";
import type { PropertyDetail, PublicProperty, PublicSettings, ReviewDto } from "@/lib/api";
import {
  absoluteUrl,
  apartmentJsonLd,
  breadcrumbJsonLd,
  clamp,
  faqJsonLd,
  itemListJsonLd,
  lodgingBusinessJsonLd,
  organizationJsonLd,
  postalAddress,
  webPageJsonLd,
} from "@/lib/seo";

const settings: PublicSettings = {
  businessName: "Lakeview Stay",
  phone: "01572900848",
  whatsapp: "8801572900848",
  email: "hello@lakeviewstay.space",
  address: "Uttara, Dhaka, Bangladesh",
  facebookUrl: "https://facebook.com/lakeviewstay",
  instagramUrl: "",
};

const review: ReviewDto = {
  id: "r1",
  guestName: "Ayesha",
  guestOrigin: "Dhaka",
  rating: 5,
  comment: "Lovely and calm.",
  source: "GUEST",
  createdAt: "2026-01-05T10:00:00Z",
  propertyName: "Dollevera",
  propertySlug: "dollevera-sector-3",
};

const property: PublicProperty = {
  id: "9a40f9c1-2b9b-4f0a-a0e3-0c8a5b1d2e3f",
  slug: "dollevera-sector-3",
  name: "Dollevera — Lakeside Apartment, Sector 3",
  summary: "A 3-bedroom apartment beside the lake in Uttara.",
  description: "Full description",
  area: "Uttara",
  city: "Dhaka",
  approxLocation: "Sector 3, Uttara, Dhaka",
  latitude: 23.875,
  longitude: 90.39,
  bedrooms: 3,
  beds: 4,
  bathrooms: 3,
  maxGuests: 6,
  sizeSqft: 1500,
  nightlyPrice: 5500,
  cleaningFee: 500,
  currency: "BDT",
  minNights: 1,
  maxNights: 30,
  checkInTime: "13:00",
  checkOutTime: "11:00",
  houseRules: ["No smoking inside"],
  isFeatured: true,
  isPlaceholder: false,
  images: [{ id: "i1", url: "/api/images/i1", alt: "Living room", sortOrder: 0 }],
  amenities: [{ id: "a1", key: "wifi", name: "Fast Wi-Fi", category: "Essentials", icon: "wifi" }],
};

const detail: PropertyDetail = {
  ...property,
  availability: {} as PropertyDetail["availability"],
  reviews: [review],
};

describe("seo helpers", () => {
  it("builds absolute URLs from the configured origin", () => {
    expect(absoluteUrl()).toMatch(/^https?:\/\/.+\/$/);
    expect(absoluteUrl("/uttara")).toMatch(/\/uttara$/);
    expect(absoluteUrl("properties")).toMatch(/\/properties$/);
  });

  it("clamps text at a word boundary", () => {
    expect(clamp("short", 20)).toBe("short");
    const long = clamp("one two three four five six", 15);
    expect(long.length).toBeLessThanOrEqual(15);
    expect(long.endsWith("…")).toBe(true);
  });

  it("publishes only the area and city, never a street address", () => {
    const address = postalAddress("Uttara", "Dhaka") as Record<string, unknown>;
    expect(address).toEqual({
      "@type": "PostalAddress",
      addressLocality: "Uttara",
      addressRegion: "Dhaka",
      addressCountry: "BD",
    });
    expect(JSON.stringify(address)).not.toMatch(/house|road/i);
  });

  it("links the organization to the business and includes social profiles", () => {
    const org = organizationJsonLd(settings) as Record<string, unknown>;
    expect(org.name).toBe("Lakeview Stay");
    expect(org.telephone).toBe("01572900848");
    expect(org.sameAs).toEqual(["https://facebook.com/lakeviewstay"]);
  });

  it("describes the business for local search without a street address", () => {
    const business = lodgingBusinessJsonLd(settings, {
      priceRange: "৳4,000–৳5,500 per night",
      rating: { value: 4.8, count: 12 },
      rooms: 2,
    }) as Record<string, unknown>;
    expect(business["@type"]).toBe("LodgingBusiness");
    expect(business.areaServed).toEqual(["Uttara", "Dhaka", "Bangladesh"]);
    expect(business.numberOfRooms).toBe(2);
    expect(business.priceRange).toBe("৳4,000–৳5,500 per night");
    expect((business.aggregateRating as Record<string, unknown>).ratingValue).toBe(4.8);
    expect(JSON.stringify(business)).not.toMatch(/addressLine|House \d/i);
  });

  it("omits aggregateRating when there are no reviews", () => {
    const business = lodgingBusinessJsonLd(settings) as Record<string, unknown>;
    expect(business).not.toHaveProperty("aggregateRating");
  });

  it("describes an apartment as both a place and a vacation rental", () => {
    const ld = apartmentJsonLd(detail) as Record<string, unknown>;
    expect(ld["@type"]).toEqual(["Apartment", "VacationRental"]);
    expect(ld.name).toBe(property.name);
    expect(ld.occupancy).toMatchObject({ maxValue: 6 });
    // Google's vacation-rental requirements: the guest count as `value`, amenities once (inside containsPlace)
    const place = ld.containsPlace as Record<string, unknown>;
    expect(place.occupancy).toMatchObject({ value: 6 });
    expect(place.additionalType).toBe("EntirePlace");
    expect(ld).not.toHaveProperty("amenityFeature");
    expect(ld.checkinTime).toMatch(/^\d{2}:\d{2}:00\+06:00$/);
    expect((ld.offers as Record<string, unknown>).price).toBe(5500);
    expect((ld.offers as Record<string, unknown>).priceCurrency).toBe("BDT");
    expect(ld.aggregateRating).toMatchObject({ ratingValue: 5, reviewCount: 1 });
    expect(ld.review).toHaveLength(1);
    expect((ld.image as string[])[0]).toMatch(/^https?:\/\/.+\/api\/images\/i1$/);
    expect(JSON.stringify(ld)).not.toMatch(/house 12/i);
  });

  it("numbers breadcrumb items in order", () => {
    const ld = breadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Uttara guide", path: "/uttara" },
    ]) as { itemListElement: { position: number; item: string }[] };
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(ld.itemListElement[1].item).toMatch(/\/uttara$/);
  });

  it("lists only live apartments and keeps placeholders out", () => {
    const ld = itemListJsonLd([property, { ...property, id: "p2", slug: "soon", isPlaceholder: true }]) as Record<string, unknown>;
    expect(ld.numberOfItems).toBe(1);
    expect(ld.itemListElement).toHaveLength(1);
  });

  it("builds FAQ and web page nodes", () => {
    const faq = faqJsonLd([{ q: "Where?", a: "Uttara." }]) as { mainEntity: unknown[] };
    expect(faq.mainEntity).toHaveLength(1);
    const page = webPageJsonLd({ path: "/uttara", name: "Guide", description: "Area guide" }) as Record<string, unknown>;
    expect(page["@id"]).toMatch(/\/uttara#webpage$/);
    expect(page.about).toEqual({ "@id": expect.stringMatching(/#business$/) });
  });
});

describe("image loader", () => {
  it("asks our own image route for each width and leaves other URLs alone", async () => {
    const load = (await import("@/lib/image-loader")).default;
    expect(load({ src: "/api/images/abc", width: 640 })).toBe("/api/images/abc?w=640");
    // Exported photos: the smallest ready-made file that is wide enough.
    const photo = "/photos/03cfd0d6-e06d-46db-bd36-d922760f3570";
    expect([64, 384, 640, 1080, 3840].map((width) => load({ src: `${photo}-1920.webp`, width }))).toEqual([384, 384, 828, 1920, 1920].map((w) => `${photo}-${w}.webp`));
    expect(load({ src: "/brand/logo.svg", width: 128 })).toBe("/brand/logo.svg?w=128");
    expect(load({ src: "data:image/png;base64,xx", width: 64 })).toBe("data:image/png;base64,xx");
    expect(load({ src: "https://example.com/a.jpg", width: 64 })).toBe("https://example.com/a.jpg");
  });
});
