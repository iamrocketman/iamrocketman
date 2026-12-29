import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { POSTS, publishedPosts, readingMinutes, type Post } from "@/content/blog";
import { splitLinks } from "@/lib/inline-links";
import { blogPostingJsonLd } from "@/lib/seo";
import snapshot from "@/server/snapshot.json";

const root = path.resolve(import.meta.dirname, "..");
const texts = (p: Post) => p.body.flatMap((b) => ("p" in b ? [b.p] : "list" in b ? b.list : []));
const PAGES = ["/", "/properties", "/uttara", "/reviews", "/blog", "/booking/status", ...snapshot.properties.map((p) => `/properties/${p.slug}`), ...POSTS.map((p) => `/blog/${p.slug}`)];

describe("blog", () => {
  it("every article has a unique address, a real date, and a title and description that fit search results", () => {
    expect(new Set(POSTS.map((p) => p.slug)).size).toBe(POSTS.length);
    for (const p of POSTS) {
      expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      for (const d of [p.date, p.updated ?? p.date]) expect(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10)).toBe(d);
      expect(p.title.length, p.slug).toBeLessThanOrEqual(65);
      expect(p.description.length, p.slug).toBeLessThanOrEqual(160);
      expect(readingMinutes(p)).toBeGreaterThan(0);
    }
  });

  it("links lead to pages that exist", () => {
    for (const p of POSTS)
      for (const t of texts(p)) {
        const parts = splitLinks(t);
        for (const x of parts) if (typeof x !== "string") expect(PAGES, `${p.slug}: ${x.href}`).toContain(x.href);
        expect(parts.filter((x) => typeof x === "string").join(""), "broken link markup").not.toMatch(/\]\(/);
      }
  });

  it("photos exist, have a description and keep their shape", async () => {
    for (const p of POSTS) {
      expect(existsSync(path.join(root, "public", p.cover.src))).toBe(true);
      expect(p.cover.alt).not.toBe("");
      for (const b of p.body) {
        if (!("photo" in b)) continue;
        expect(b.alt).not.toBe("");
        const m = await sharp(path.join(root, "public", b.photo)).metadata();
        expect([b.width, b.height], b.photo).toEqual([m.width, m.height]);
      }
    }
  });

  it("prices are never written into the text, where they would go out of date", () => {
    for (const p of POSTS) for (const t of [p.title, p.description, ...texts(p)]) expect(t).not.toMatch(/৳|\bBDT\b|\btaka \d|\d,\d{3}/);
  });

  it("shows newest first and holds back future articles", () => {
    expect(publishedPosts("2026-12-28")).toEqual([]);
    const dates = publishedPosts("2099-01-01").map((p) => p.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("describes an article for search engines", () => {
    const ld = blogPostingJsonLd(POSTS[0], snapshot.settings);
    expect(ld).toMatchObject({ "@type": "BlogPosting", headline: POSTS[0].title, datePublished: POSTS[0].date });
    expect(ld.image).toMatch(/^https?:\/\//);
  });
});
