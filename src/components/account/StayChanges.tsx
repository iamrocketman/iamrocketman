"use client";

import { useState } from "react";
import { CalendarClock, CalendarRange, CheckCircle2, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { api, ClientApiError } from "@/lib/client";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatBDT } from "@/lib/pricing";
import { CHANGE_MIN_HOURS, LOCK_HOURS, REFUND_TIERS } from "@/lib/policy";
import { FieldError, FormAlert } from "./AuthCard";

export type OpenChange = {
  status: string; oldCheckIn: string; oldCheckOut: string; checkIn: string; checkOut: string; nights: number; newTotal: number;
  difference: number; expiresAt: string | null; method: string | null; trxId: string | null; decidedAt: string | null;
  payTo?: { bkash: string; nagad: string; upay: string; instructions: string } | null;
};
export type SelfService = {
  checkInAt: string; hoursToCheckIn: number | null; canCancel: boolean; cancelPercent: number | null; refundIfCancelled: number; paid: number; locked: boolean;
  canChange: boolean; change: OpenChange | null; lastChange: OpenChange | null;
};
type Plan = { checkIn: string; checkOut: string; nights: number; newTotal: number; oldTotal: number; difference: number; payNow: number; refund: number };

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const reload = () => window.location.reload();
const url = (reference: string, tail = "") => `/api/account/bookings/${encodeURIComponent(reference)}${tail}`;

/** The cancellation policy with this booking's own deadlines, the current tier highlighted. */
export function PolicyCard({ s, status, refundDue, refundSentAt }: { s: SelfService; status: string; refundDue: number; refundSentAt: string | null }) {
  const at = new Date(s.checkInAt).getTime();
  const by = (hours: number) => formatDateTime(new Date(at - hours * 3_600_000));
  const active = ["CONFIRMED", "PAYMENT_SUBMITTED"].includes(status);
  return (
    <div className="card p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck className="size-5 text-brand" aria-hidden /> Cancellation & refund policy</h2>
      {refundDue > 0 && (
        <p className={`mt-3 rounded-xl p-3 text-sm font-medium ${refundSentAt ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
          {refundSentAt
            ? `Your refund of ${formatBDT(refundDue)} was sent on ${formatDateTime(new Date(refundSentAt))}.`
            : `Refund of ${formatBDT(refundDue)} on its way: we send it to the number you paid from, usually within 3 working days.`}
        </p>
      )}
      <ul className="mt-4 space-y-2 text-sm">
        {REFUND_TIERS.map((t, i) => {
          const upper = i === 0 ? Infinity : REFUND_TIERS[i - 1].minHours;
          const current = active && s.hoursToCheckIn !== null && s.hoursToCheckIn >= t.minHours && s.hoursToCheckIn < upper;
          return (
            <li key={t.percent} className={`flex justify-between gap-3 rounded-xl px-3 py-2 ${current ? "bg-emerald-50 font-semibold text-emerald-900" : "bg-ivory"}`}>
              <span>{t.label}{active ? <span className="block text-xs font-normal text-slate">until {by(t.minHours)}</span> : null}</span>
              <span className="shrink-0">{t.percent}% back</span>
            </li>
          );
        })}
        <li className={`flex justify-between gap-3 rounded-xl px-3 py-2 ${active && s.locked ? "bg-brand-soft font-semibold text-brand-dark" : "bg-ivory"}`}>
          <span>Last {LOCK_HOURS} hours before check-in{active ? <span className="block text-xs font-normal text-slate">from {by(LOCK_HOURS)}</span> : null}</span>
          <span className="shrink-0">Locked, no refund</span>
        </li>
      </ul>
      <p className="mt-3 text-xs text-slate">
        Dates can be changed until {active ? by(CHANGE_MIN_HOURS) : "7 days before check-in"}, to free dates only. Percentages are of what you have paid.
      </p>
    </div>
  );
}

/** Cancel a paid or confirmed booking, showing the refund before the guest confirms. */
export function CancelBookingButton({ reference, s }: { reference: string; s: SelfService }) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (s.locked)
    return <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">Check-in is less than {LOCK_HOURS} hours away, so this booking is locked: it can&apos;t be cancelled or changed online.</p>;
  if (!s.canCancel) return null;
  async function cancel() {
    setPending(true);
    setError("");
    try {
      await api(url(reference, "/cancel"), { method: "POST" });
      reload();
    } catch (e) {
      setError(errText(e, "Could not cancel the booking."));
      setPending(false);
    }
  }
  if (!asking)
    return <button onClick={() => setAsking(true)} className="btn btn-ghost w-full"><XCircle className="size-4" /> Cancel booking</button>;
  return (
    <div className="space-y-3 rounded-2xl border border-brand/30 bg-brand-soft/40 p-4" role="group" aria-label="Confirm cancellation">
      <p className="text-sm font-medium">
        Cancel booking {reference}?{" "}
        {s.paid > 0 ? <>You will get <b>{formatBDT(s.refundIfCancelled)}</b> back ({s.cancelPercent}% of {formatBDT(s.paid)} paid).</> : "Nothing has been paid yet."}{" "}
        This can&apos;t be undone.
      </p>
      <FormAlert msg={error} />
      <div className="flex gap-2">
        <button onClick={cancel} disabled={pending} className="btn btn-primary btn-sm flex-1">
          {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />} Yes, cancel
        </button>
        <button onClick={() => setAsking(false)} disabled={pending} className="btn btn-ghost btn-sm flex-1">Keep it</button>
      </div>
    </div>
  );
}

/** Pick new dates, see the price, confirm. */
export function ChangeDates({ reference, checkIn, checkOut, s }: { reference: string; checkIn: string; checkOut: string; s: SelfService }) {
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState({ checkIn, checkOut });
  const [plan, setPlan] = useState<Plan | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  if (!s.canChange) return null;
  const today = new Date().toISOString().slice(0, 10);

  async function send(preview: boolean) {
    setBusy(preview ? "check" : "save");
    setErrors({});
    setError("");
    try {
      const r = await api<{ plan?: Plan }>(url(reference, "/change"), { json: { ...dates, preview } });
      if (preview) setPlan(r.plan ?? null);
      else reload();
    } catch (e) {
      setPlan(null);
      if (e instanceof ClientApiError && Object.keys(e.errors).length) setErrors(e.errors);
      else setError(errText(e, "Could not check those dates."));
    } finally {
      setBusy(null);
    }
  }
  const set = (k: "checkIn" | "checkOut") => (e: React.ChangeEvent<HTMLInputElement>) => {
    setDates((d) => ({ ...d, [k]: e.target.value }));
    setPlan(null);
  };

  if (!open)
    return <button onClick={() => setOpen(true)} className="btn btn-ghost w-full"><CalendarRange className="size-4" /> Change dates</button>;
  return (
    <div className="space-y-3 rounded-2xl border border-line bg-ivory p-4">
      <p className="text-sm font-semibold">Choose your new dates</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-slate">Check-in
          <input type="date" className="field mt-1" min={today} value={dates.checkIn} onChange={set("checkIn")} />
          <FieldError msg={errors.checkIn} />
        </label>
        <label className="text-xs font-semibold text-slate">Check-out
          <input type="date" className="field mt-1" min={dates.checkIn || today} value={dates.checkOut} onChange={set("checkOut")} />
          <FieldError msg={errors.checkOut} />
        </label>
      </div>
      <FormAlert msg={error} />
      {plan && (
        <div className="rounded-xl bg-white p-3 text-sm">
          <p className="font-semibold text-emerald-800">These dates are free.</p>
          <p className="mt-1">{plan.nights} night{plan.nights > 1 ? "s" : ""}, new total {formatBDT(plan.newTotal)} (was {formatBDT(plan.oldTotal)}).</p>
          {plan.payNow > 0 && <p className="mt-1 font-semibold">You pay {formatBDT(plan.payNow)} more, online, before the change is confirmed. We hold the new dates for 6 hours.</p>}
          {plan.refund > 0 && <p className="mt-1 font-semibold">It costs less: we refund {formatBDT(plan.refund)}.</p>}
          {plan.difference < 0 && plan.refund === 0 && <p className="mt-1 font-semibold">It costs less: your balance at check-in goes down by {formatBDT(-plan.difference)}.</p>}
          {plan.difference === 0 && <p className="mt-1">Same price.</p>}
        </div>
      )}
      <div className="flex gap-2">
        {!plan ? (
          <button onClick={() => send(true)} disabled={!!busy} className="btn btn-primary btn-sm flex-1">
            {busy === "check" ? <Loader2 className="size-4 animate-spin" /> : <CalendarClock className="size-4" />} Check dates & price
          </button>
        ) : (
          <button onClick={() => send(false)} disabled={!!busy} className="btn btn-primary btn-sm flex-1">
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            {plan.payNow > 0 ? " Hold dates and pay" : " Confirm new dates"}
          </button>
        )}
        <button onClick={() => { setOpen(false); setPlan(null); }} disabled={!!busy} className="btn btn-ghost btn-sm flex-1">Close</button>
      </div>
    </div>
  );
}

/** A date change waiting for the guest's payment, or for us to check it. */
export function PendingChange({ reference, c }: { reference: string; c: OpenChange }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"pay" | "withdraw" | null>(null);
  async function pay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy("pay");
    setErrors({});
    setError("");
    try {
      await api(url(reference, "/change/pay"), { json: { method: f.get("method"), senderNumber: f.get("senderNumber"), trxId: f.get("trxId") } });
      reload();
    } catch (err) {
      if (err instanceof ClientApiError && Object.keys(err.errors).length) setErrors(err.errors);
      else setError(errText(err, "Could not send the payment details."));
      setBusy(null);
    }
  }
  async function withdraw() {
    setBusy("withdraw");
    try {
      await api(url(reference, "/change/withdraw"), { method: "POST" });
      reload();
    } catch (err) {
      setError(errText(err, "Could not withdraw the change."));
      setBusy(null);
    }
  }
  const range = `${formatDate(c.checkIn)} – ${formatDate(c.checkOut)}`;
  if (c.status === "PAYMENT_SUBMITTED")
    return (
      <div className="card border-amber-300 p-5 text-sm">
        <p className="font-bold">Date change to {range}: we&apos;re checking your payment</p>
        <p className="mt-1 text-charcoal/75">You sent {formatBDT(c.difference)} (TrxID {c.trxId}). We&apos;ll email you as soon as the new dates are confirmed. Until then your current dates stay.</p>
      </div>
    );
  const numbers = [["BKASH", "bKash", c.payTo?.bkash], ["NAGAD", "Nagad", c.payTo?.nagad], ["UPAY", "Upay", c.payTo?.upay]].filter(([, , n]) => n) as [string, string, string][];
  return (
    <div className="card space-y-3 border-brand/30 p-5 text-sm">
      <p className="font-bold">Pay {formatBDT(c.difference)} to move your stay to {range}</p>
      <p className="text-charcoal/75">
        We&apos;re holding these dates{c.expiresAt ? ` until ${formatDateTime(new Date(c.expiresAt))}` : ""}. Send the money, then enter the details below.
        Your current dates ({formatDate(c.oldCheckIn)} – {formatDate(c.oldCheckOut)}) stay until we confirm.
      </p>
      {numbers.length > 0 && (
        <ul className="space-y-1">{numbers.map(([, label, n]) => <li key={label}><b>{label}</b> (Send Money): {n}</li>)}</ul>
      )}
      {c.payTo?.instructions && <p className="whitespace-pre-line text-charcoal/75">{c.payTo.instructions}</p>}
      <form onSubmit={pay} className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs font-semibold text-slate">Paid with
          <select name="method" className="field mt-1" defaultValue={numbers[0]?.[0] ?? "BKASH"}>
            {(numbers.length ? numbers : [["BKASH", "bKash", ""], ["NAGAD", "Nagad", ""], ["UPAY", "Upay", ""]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <FieldError msg={errors.method} />
        </label>
        <label className="text-xs font-semibold text-slate">Your number
          <input name="senderNumber" className="field mt-1" inputMode="tel" placeholder="01XXXXXXXXX" required />
          <FieldError msg={errors.senderNumber} />
        </label>
        <label className="text-xs font-semibold text-slate">Transaction ID
          <input name="trxId" className="field mt-1" placeholder="e.g. 9BC7XYZ12" required />
          <FieldError msg={errors.trxId} />
        </label>
        <FormAlert msg={error} />
        <div className="flex gap-2 sm:col-span-3">
          <button disabled={!!busy} className="btn btn-primary btn-sm flex-1">{busy === "pay" ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} I&apos;ve paid</button>
          <button type="button" onClick={withdraw} disabled={!!busy} className="btn btn-ghost btn-sm flex-1">Keep my current dates</button>
        </div>
      </form>
    </div>
  );
}
