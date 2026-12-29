import type { Metadata } from "next";
import { JsonLd } from "@/components/site/JsonLd";
import { PostCard } from "@/components/site/PostCard";
import { publishedPosts } from "@/content/blog";
import { absoluteUrl, breadcrumbJsonLd, webPageJsonLd } from "@/lib/seo";
import { dhakaToday } from "@/lib/today";

const TITLE = "Blog: Staying in Uttara, Dhaka";
const DESCRIPTION = "Practical articles from the owners of Lakeview Stay: getting in from Dhaka airport, what is within walking distance, and choosing an apartment in Uttara.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/blog" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/blog", images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Lakeview Stay blog" }] },
};

export default function BlogPage() {
  const [first, ...rest] = publishedPosts(dhakaToday());
  return (
    <div className="container-page py-10 md:py-16">
      <header className="max-w-3xl">
        <h1 className="text-4xl font-extrabold leading-[1.02] md:text-6xl">
          Notes from <span className="accent font-normal text-brand">Uttara</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-charcoal/70">Getting here, getting around and choosing where to stay, from the people who look after the apartments.</p>
      </header>
      {first && (
        <div className="mt-12 md:mt-16">
          <PostCard post={first} large priority />
        </div>
      )}
      {rest.length > 0 && (
        <div className="mt-14 grid gap-x-8 gap-y-14 border-t border-line pt-14 md:grid-cols-2">
          {rest.map((p) => <PostCard key={p.slug} post={p} />)}
        </div>
      )}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            webPageJsonLd({ path: "/blog", name: TITLE, description: DESCRIPTION, image: absoluteUrl("/opengraph-image.png") }),
            breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }]),
          ],
        }}
      />
    </div>
  );
}
