import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { JsonLd } from "@/components/site/JsonLd";
import { PostCard, PostMeta } from "@/components/site/PostCard";
import { shortLocation } from "@/components/site/PropertyCard";
import { PropertyPhoto } from "@/components/site/PropertyPhoto";
import { publishedPosts, type Block } from "@/content/blog";
import type { PublicProperty } from "@/lib/api";
import { getPublicProperties } from "@/lib/catalog";
import { splitLinks } from "@/lib/inline-links";
import { formatBDT } from "@/lib/pricing";
import { blogPostingJsonLd, breadcrumbJsonLd } from "@/lib/seo";
import { getSettings, whatsappLink } from "@/lib/settings";
import { dhakaToday } from "@/lib/today";

const find = (slug: string) => publishedPosts(dhakaToday()).find((p) => p.slug === slug);

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const post = find((await params).slug);
  if (!post) return { title: "Article not found", robots: { index: false } };
  const { title, description, cover } = post;
  return {
    title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: { type: "article", title, description, url: `/blog/${post.slug}`, publishedTime: post.date, modifiedTime: post.updated ?? post.date, images: [{ url: cover.src, alt: cover.alt }] },
    twitter: { card: "summary_large_image", title, description, images: [cover.src] },
  };
}

function Text({ children }: { children: string }) {
  return splitLinks(children).map((x, i) =>
    typeof x === "string" ? x : <Link key={i} href={x.href} className="font-semibold text-brand underline decoration-brand/40 underline-offset-4 hover:decoration-brand">{x.text}</Link>,
  );
}

/** Both apartments' live figures, so an article never shows an old price. */
function Compare({ properties }: { properties: PublicProperty[] }) {
  if (properties.length < 2) return <p>See the <Link href="/properties" className="font-semibold text-brand underline underline-offset-4">apartments page</Link> for current sizes and prices.</p>;
  const rows: [string, (p: PublicProperty) => string][] = [
    ["Price per night", (p) => formatBDT(Number(p.nightlyPrice))],
    ["Guests", (p) => `Up to ${p.maxGuests}`],
    ["Bedrooms", (p) => String(p.bedrooms)],
    ["Bathrooms", (p) => String(p.bathrooms)],
    ["Size", (p) => (p.sizeSqft ? `${p.sizeSqft.toLocaleString("en-US")}\u00a0sq\u00a0ft` : "Ask us")],
  ];
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full table-fixed text-left text-base">
        <thead>
          <tr className="border-b border-line align-bottom">
            <td className="p-4" />
            {properties.map((p) => (
              <th key={p.id} scope="col" className="p-4 font-display font-bold">
                <Link href={`/properties/${p.slug}`} className="underline decoration-brand/40 underline-offset-4 hover:decoration-brand">{shortLocation(p).split(",")[0]}</Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th scope="row" className="p-4 font-medium text-slate">{label}</th>
              {properties.map((p) => <td key={p.id} className="p-4 font-semibold tabular-nums">{value(p)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockView({ block, properties }: { block: Block; properties: PublicProperty[] }) {
  if ("h" in block) return <h2 className="pt-6 text-2xl font-bold text-charcoal md:text-3xl">{block.h}</h2>;
  if ("p" in block) return <p><Text>{block.p}</Text></p>;
  if ("list" in block)
    return (
      <ul className="list-disc space-y-3 pl-5 marker:text-brand">
        {block.list.map((x) => <li key={x} className="pl-1"><Text>{x}</Text></li>)}
      </ul>
    );
  if ("photo" in block)
    return (
      <figure className={block.height > block.width ? "max-w-sm" : ""}>
        <Image src={block.photo} alt={block.alt} width={block.width} height={block.height} sizes="(min-width:768px) 680px, 100vw" className="h-auto w-full rounded-[1.5rem]" />
        <figcaption className="mt-3 text-sm text-slate">{block.alt}</figcaption>
      </figure>
    );
  return <Compare properties={properties} />;
}

export default async function BlogPostPage({ params }: PageProps<"/blog/[slug]">) {
  const post = find((await params).slug);
  if (!post) notFound();
  const [properties, settings] = await Promise.all([getPublicProperties(), getSettings()]);
  const others = publishedPosts(dhakaToday()).filter((p) => p.slug !== post.slug).slice(0, 2);
  const wa = whatsappLink(settings.whatsapp, `Hello Lakeview Stay, I read "${post.title}" and have a question.`);

  return (
    <div className="container-page py-8 md:py-12">
      <article>
        <header className="max-w-4xl">
          <nav aria-label="Breadcrumb" className="text-sm text-slate">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li><Link href="/" className="hover:text-charcoal">Home</Link></li>
              <li aria-hidden>/</li>
              <li><Link href="/blog" className="hover:text-charcoal">Blog</Link></li>
            </ol>
          </nav>
          <h1 className="mt-6 text-4xl font-extrabold leading-[1.05] md:text-6xl">{post.title}</h1>
          <PostMeta post={post} className="mt-5" />
        </header>
        <div className="relative mt-8 aspect-[4/3] overflow-hidden rounded-[2rem] bg-ivory-deep md:mt-10 md:aspect-[21/9]">
          <PropertyPhoto src={post.cover.src} alt={post.cover.alt} sizes="(min-width:1280px) 1216px, 100vw" priority />
        </div>
        <div className="mx-auto mt-10 max-w-[42.5rem] space-y-6 text-lg leading-relaxed text-charcoal/80 md:mt-14">
          {post.body.map((b, i) => <BlockView key={i} block={b} properties={properties.filter((p) => !p.isPlaceholder)} />)}
          <div className="flex flex-wrap gap-3 border-t border-line pt-8">
            <Link href="/properties" className="btn btn-primary">Check free dates</Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">
                <MessageCircle className="size-4" aria-hidden /> Ask us on WhatsApp
              </a>
            )}
          </div>
        </div>
      </article>
      {others.length > 0 && (
        <section aria-labelledby="more-h" className="mt-20 border-t border-line pt-12">
          <h2 id="more-h" className="text-3xl font-extrabold">More articles</h2>
          <div className="mt-8 grid gap-x-8 gap-y-12 md:grid-cols-2">
            {others.map((p) => <PostCard key={p.slug} post={p} as="h3" />)}
          </div>
        </section>
      )}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            blogPostingJsonLd(post, settings),
            breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: post.title, path: `/blog/${post.slug}` }]),
          ],
        }}
      />
    </div>
  );
}
