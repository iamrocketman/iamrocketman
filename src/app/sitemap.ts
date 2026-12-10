import type { MetadataRoute } from "next";
import { apiGet, type PublicProperty } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const properties = await apiGet<PublicProperty[]>("/api/properties").catch(() => [] as PublicProperty[]);
  return [
    { url: `${site}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${site}/properties`, changeFrequency: "daily", priority: 0.9 },
    { url: `${site}/reviews`, changeFrequency: "weekly", priority: 0.6 },
    ...properties
      .filter((p) => !p.isPlaceholder)
      .map((p) => ({ url: `${site}/properties/${p.slug}`, changeFrequency: "daily" as const, priority: 0.8 })),
  ];
}
