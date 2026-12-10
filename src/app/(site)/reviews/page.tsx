import type { Metadata } from "next";
import Link from "next/link";
import { Star } from "lucide-react";
import { apiGet, type ReviewDto } from "@/lib/api";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = {
  title: "Guest reviews",
  description: "What guests say about their stay at Lakeview Stay's furnished apartments in Uttara, Dhaka.",
  alternates: { canonical: "/reviews" },
};

function Stars({ n, size = "size-4" }: { n: number; size?: string }) {
  return (
    <span className="flex gap-0.5 text-brand" aria-label={`${n} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => <Star key={i} className={`${size} ${i < Math.round(n) ? "fill-current" : "opacity-25"}`} aria-hidden />)}
    </span>
  );
}

export default async function ReviewsPage({ searchParams }: PageProps<"/reviews">) {
  const sp = await searchParams;
  const all = await apiGet<ReviewDto[]>("/api/reviews?all=1").catch(() => [] as ReviewDto[]);
  const places = [...new Map(all.filter((r) => r.propertySlug && r.propertyName).map((r) => [r.propertySlug!, r.propertyName!])).entries()];
  const slug = typeof sp.property === "string" ? sp.property : "";
  const reviews = slug ? all.filter((r) => r.propertySlug === slug) : all;
  const avg = reviews.length ? reviews.reduce((a, r) => a + r.rating, 0) / reviews.length : 0;
  const counts = [5, 4, 3, 2, 1].map((n) => [n, reviews.filter((r) => r.rating === n).length] as const);

  return (
    <div className="container-page py-12 md:py-16">
      <p className="eyebrow">Guest reviews</p>
      <h1 className="mt-3 text-3xl font-extrabold md:text-5xl">What our guests <span className="accent font-normal text-brand">say</span></h1>

      {all.length === 0 ? (
        <p className="mt-8 max-w-xl text-charcoal/75">Reviews from our guests will appear here soon.</p>
      ) : (
        <>
          <div className="mt-8 grid gap-6 md:grid-cols-[280px_1fr]">
            <div className="card p-6">
              <p className="text-5xl font-extrabold">{avg.toFixed(1)}</p>
              <div className="mt-2"><Stars n={avg} size="size-5" /></div>
              <p className="mt-2 text-sm text-slate">{reviews.length} review{reviews.length === 1 ? "" : "s"}</p>
              <dl className="mt-5 space-y-1.5 text-sm">
                {counts.map(([n, c]) => (
                  <div key={n} className="flex items-center gap-2">
                    <dt className="w-3 text-slate">{n}</dt>
                    <dd className="h-2 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand" style={{ width: `${reviews.length ? (c / reviews.length) * 100 : 0}%` }} /></dd>
                    <dd className="w-6 text-right text-slate">{c}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {places.length > 1 && (
              <nav aria-label="Filter by apartment" className="flex flex-wrap content-start gap-2">
                <Link href="/reviews" className={`btn btn-sm ${slug ? "btn-ghost" : "btn-dark"}`}>All apartments</Link>
                {places.map(([s, name]) => (
                  <Link key={s} href={`/reviews?property=${encodeURIComponent(s)}`} className={`btn btn-sm ${slug === s ? "btn-dark" : "btn-ghost"}`}>{name}</Link>
                ))}
              </nav>
            )}
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {reviews.map((r) => (
              <figure key={r.id} className="card flex flex-col p-6">
                <div className="flex items-center justify-between gap-2">
                  <Stars n={r.rating} />
                  <span className="text-xs text-slate">{formatDate(r.createdAt.slice(0, 10), { month: "long", year: "numeric" })}</span>
                </div>
                <blockquote className="mt-4 flex-1 whitespace-pre-line leading-relaxed text-charcoal/80">“{r.comment}”</blockquote>
                <figcaption className="mt-5 text-sm">
                  <span className="font-semibold">{r.guestName}</span>
                  {r.guestOrigin && <span className="text-slate"> · {r.guestOrigin}</span>}
                  <span className="block text-xs text-slate">
                    {r.propertyName && r.propertySlug ? <>Stayed at <Link href={`/properties/${r.propertySlug}`} className="underline-offset-2 hover:underline">{r.propertyName}</Link></> : "Lakeview Stay guest"}
                    {r.source === "AIRBNB" && " · Review from Airbnb"}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
