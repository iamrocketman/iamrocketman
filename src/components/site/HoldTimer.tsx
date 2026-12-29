"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";

const TOTAL = 5 * 60;

/** The countdown while dates are kept for this visitor. Stays on screen while they fill in the form. */
export function HoldTimer({ until }: { until: number }) {
  const [left, setLeft] = useState(() => secondsTo(until));
  useEffect(() => {
    const t = setInterval(() => setLeft(secondsTo(until)), 250);
    return () => clearInterval(t);
  }, [until]);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const hurry = left <= 60;
  return (
    <div className={`sticky top-24 z-20 overflow-hidden rounded-2xl border shadow-sm ${hurry ? "border-brand/30 bg-brand-soft text-brand-dark" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <div className="flex items-center gap-3 px-4 py-2">
        <Clock className="size-5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 text-xs leading-snug">
          <strong className="block text-sm">Dates kept for you</strong>
          Send your request in time
        </p>
        <span role="timer" aria-label="Time left" className="font-display text-2xl font-extrabold tabular-nums">{clock}</span>
      </div>
      <div className="h-1 bg-black/5" aria-hidden>
        <div className={`h-full transition-[width] duration-300 ease-linear ${hurry ? "bg-brand" : "bg-amber-500"}`} style={{ width: `${Math.min(100, (left / TOTAL) * 100)}%` }} />
      </div>
      {/* Read out once at the start and once near the end, not every second. */}
      <span className="sr-only" role="status">{hurry ? "Less than one minute left to send your request." : "These dates are kept for you for 5 minutes."}</span>
    </div>
  );
}

const secondsTo = (until: number) => Math.max(0, Math.ceil((until - Date.now()) / 1000));
