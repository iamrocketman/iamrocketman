"use client";

import { useState } from "react";
import { Loader2, Send, Star } from "lucide-react";
import { api, ClientApiError } from "@/lib/client";

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function ReviewForm({ reference, token, firstName }: { reference: string; token: string; firstName: string }) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const shown = hover || rating;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!rating) return setErrors({ rating: "Choose 1 to 5 stars" });
    setPending(true);
    setErrors({});
    setError("");
    try {
      await api(`/api/review/${encodeURIComponent(reference)}`, {
        json: {
          t: token || undefined, rating, comment: String(f.get("comment") ?? ""),
          guestName: String(f.get("guestName") ?? ""), guestOrigin: String(f.get("guestOrigin") ?? "") || null,
        },
      });
      window.location.reload();
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrors(err.errors);
        setError(err.code === "ALREADY_REVIEWED" ? "You have already reviewed this stay. Thank you!" : err.message);
      } else setError("Something went wrong. Please try again.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mt-6 space-y-5 p-5" noValidate>
      <div>
        <p className="label">Your rating</p>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
              onClick={() => setRating(n)} onMouseEnter={() => setHover(n)}
              className="rounded-lg p-1 text-brand transition hover:scale-110"
            >
              <Star className={`size-8 ${n <= shown ? "fill-current" : "opacity-30"}`} aria-hidden />
            </button>
          ))}
          <span className="ml-2 text-sm font-semibold text-charcoal/75">{WORDS[shown]}</span>
        </div>
        {errors.rating && <p className="mt-1 text-xs text-brand">{errors.rating}</p>}
      </div>
      <div>
        <label className="label" htmlFor="comment">Your review</label>
        <textarea id="comment" name="comment" required rows={5} maxLength={2000} placeholder="What did you like? Anything we could do better?" className="field" aria-invalid={!!errors.comment} />
        {errors.comment && <p className="mt-1 text-xs text-brand">{errors.comment}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="guestName">Name to show</label>
          <input id="guestName" name="guestName" defaultValue={firstName} maxLength={80} className="field" aria-invalid={!!errors.guestName} />
          {errors.guestName && <p className="mt-1 text-xs text-brand">{errors.guestName}</p>}
        </div>
        <div>
          <label className="label" htmlFor="guestOrigin">Where you are from (optional)</label>
          <input id="guestOrigin" name="guestOrigin" maxLength={80} placeholder="e.g. Dhaka, Bangladesh" className="field" />
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{error}</p>}
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send review
      </button>
      <p className="text-xs text-slate">By sending it you agree that we may show your review, name and city on our website.</p>
    </form>
  );
}
