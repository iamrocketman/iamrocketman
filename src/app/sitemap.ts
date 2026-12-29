import type { MetadataRoute } from "next";
import { apiGet, type PublicProperty } from "@/lib/api";
import { publishedPosts } from "@/content/blog";
import { SITE_URL } from "@/lib/seo";
import { dhakaToday } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const properties = await apiGet<PublicProperty[]>("/api/properties").catch(() => [] as PublicProperty[]);
  const today = new Date();
  const posts = publishedPosts(dhakaToday());
  return [
    { url: `${SITE_URL}/`, lastModified: today, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/properties`, lastModified: today, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/uttara`, lastModified: today, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/reviews`, lastModified: today, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/blog`, lastModified: posts[0]?.date, changeFrequency: "weekly", priority: 0.6 },
    ...posts.map((p) => ({ url: `${SITE_URL}/blog/${p.slug}`, lastModified: p.updated ?? p.date, changeFrequency: "monthly" as const, priority: 0.6 })),
    ...properties
      .filter((p) => !p.isPlaceholder)
      .map((p) => ({ url: `${SITE_URL}/properties/${p.slug}`, lastModified: today, changeFrequency: "daily" as const, priority: 0.8 })),
  ];
}
