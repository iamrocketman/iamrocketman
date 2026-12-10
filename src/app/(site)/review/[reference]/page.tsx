import Link from "next/link";
import { CalendarDays, Heart } from "lucide-react";
import { ApiError, apiGet } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { ReviewForm } from "./ReviewForm";

export const dynamic = "force-dynamic";
// The link carries a secret: never send it to other sites as a referrer, never index it.
export const metadata = { title: "Review your stay", referrer: "no-referrer", robots: { index: false, follow: false } };

export type ReviewInfo = {
  reference: string; propertyName: string; guestFirstName: string; checkIn: string; checkOut: string; stayEnded: boolean; submitted: boolean;
};

export default async function ReviewPage({ params, searchParams }: PageProps<"/review/[reference]">) {
  const { reference } = await params;
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t.slice(0, 200) : "";
  let info: ReviewInfo | null = null;
  try {
    info = await apiGet<ReviewInfo>(`/api/review/${encodeURIComponent(reference)}`, { guest: true, headers: t ? { "x-review-token": t } : {} });
  } catch (e) {
    if (!(e instanceof ApiError && (e.status === 404 || e.status === 429))) throw e;
  }

  if (!info) {
    return (
      <div className="container-page max-w-xl py-14">
        <h1 className="text-3xl font-extrabold">Review link not valid</h1>
        <p className="mt-3 text-charcoal/75">Please use the link in the email we sent after your stay, or sign in to your account and open this page again.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/account/login" className="btn btn-primary">Sign in</Link>
          <Link href="/reviews" className="btn btn-ghost">Read guest reviews</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page max-w-xl py-10 md:py-14">
      <p className="text-sm font-semibold text-brand">Booking {info.reference}</p>
      <h1 className="mt-1 text-3xl font-extrabold">{info.submitted ? "Thank you for your review" : `How was your stay, ${info.guestFirstName}?`}</h1>
      <div className="card mt-6 p-5">
        <p className="font-bold">{info.propertyName}</p>
        <p className="mt-1 flex items-center gap-2 text-sm text-charcoal/75">
          <CalendarDays className="size-4 text-brand" aria-hidden /> {formatDate(info.checkIn)} – {formatDate(info.checkOut)}
        </p>
      </div>
      {info.submitted ? (
        <div className="mt-6 flex gap-3 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">
          <Heart className="size-5 shrink-0" aria-hidden />
          <p>We have your review. It means a lot to us. We read every one before it appears on the website.</p>
        </div>
      ) : !info.stayEnded ? (
        <p className="mt-6 rounded-2xl bg-amber-100 p-4 text-sm text-amber-900">You can review your stay after checkout. We will email you a reminder.</p>
      ) : (
        <ReviewForm reference={info.reference} token={t} firstName={info.guestFirstName} />
      )}
    </div>
  );
}
