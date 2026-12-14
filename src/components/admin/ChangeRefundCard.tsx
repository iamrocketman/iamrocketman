"use client";

import { useState } from "react";
import { CalendarClock, Check, HandCoins, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmtDate, fmtDateTime, formatBDT } from "@/components/admin/kit";
import { api, ClientApiError } from "@/lib/client";

export type AdminChange = {
  status: string; oldCheckIn: string; oldCheckOut: string; checkIn: string; checkOut: string; nights: number; newTotal: number;
  difference: number; expiresAt: string | null; method: string | null; senderNumber: string | null; trxId: string | null; createdAt: string;
};

const METHODS: [string, string][] = [["BKASH", "bKash"], ["NAGAD", "Nagad"], ["UPAY", "Upay"], ["CASH", "Cash"], ["BANK_TRANSFER", "Bank transfer"], ["OTHER", "Other"]];

/** A guest's open date change (approve or reject the payment), and a refund waiting to be sent. */
export function ChangeRefundCard({ id, change, refundDue, refundSentAt, refundNote, onChanged }: {
  id: string; change: AdminChange | null; refundDue: number; refundSentAt: string | null; refundNote: string | null; onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [method, setMethod] = useState("BKASH");
  const [note, setNote] = useState("");
  if (!change && refundDue <= 0) return null;

  async function run(kind: string, body: Record<string, unknown>, done: string) {
    setBusy(kind);
    setMsg(null);
    try {
      await api(`/api/admin/bookings/${id}/${kind}`, { json: { notify: true, ...body } });
      setMsg({ ok: true, text: done });
      onChanged();
      window.dispatchEvent(new Event("admin:changed"));
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ClientApiError ? e.message : "Something went wrong. Please try again." });
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className={change?.status === "PAYMENT_SUBMITTED" || (refundDue > 0 && !refundSentAt) ? "border-amber-400" : ""}>
      <CardHeader><CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" /> Date change & refund</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {change && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="font-semibold">
              Guest wants {fmtDate(change.checkIn)} – {fmtDate(change.checkOut)} ({change.nights} night{change.nights > 1 ? "s" : ""})
            </p>
            <p className="text-muted-foreground">Now {fmtDate(change.oldCheckIn)} – {fmtDate(change.oldCheckOut)}. New total {formatBDT(change.newTotal)}, difference {formatBDT(change.difference)}.</p>
            {change.status === "AWAITING_PAYMENT" && (
              <p>Waiting for the guest to pay {formatBDT(change.difference)}{change.expiresAt ? ` (dates held until ${fmtDateTime(change.expiresAt)})` : ""}.</p>
            )}
            {change.status === "PAYMENT_SUBMITTED" && (
              <p className="rounded bg-amber-50 p-2 text-amber-900">
                Guest says they sent {formatBDT(change.difference)} by {change.method} from {change.senderNumber}, TrxID <b>{change.trxId}</b>. Check it arrived.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {change.status === "PAYMENT_SUBMITTED" && (
                <Button size="sm" disabled={!!busy} onClick={() => run("change-approve", {}, "Change applied. The guest has been emailed their new dates.")}>
                  {busy === "change-approve" ? <Loader2 className="animate-spin" /> : <Check />} Money received: approve change
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("change-reject", {}, "Change rejected. The booking keeps its dates; the guest has been emailed.")}>
                {busy === "change-reject" ? <Loader2 className="animate-spin" /> : <X />} Reject change
              </Button>
            </div>
          </div>
        )}

        {refundDue > 0 && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="flex items-center gap-2 font-semibold"><HandCoins className="size-4" /> Refund {formatBDT(refundDue)}</p>
            {refundSentAt ? (
              <p className="text-emerald-700">Sent {fmtDateTime(refundSentAt)}{refundNote ? ` · ${refundNote}` : ""}.</p>
            ) : (
              <>
                <p className="text-muted-foreground">Send it to the number the guest paid from (see Payments), then record it here. The guest is emailed.</p>
                <div className="flex flex-wrap gap-2">
                  <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-9 rounded-md border bg-background px-2" aria-label="Refund method">
                    {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note, e.g. TrxID (optional)" className="h-9 w-56" />
                  <Button size="sm" disabled={!!busy} onClick={() => run("refund-sent", { method, note: note || null }, "Refund recorded and the guest emailed.")}>
                    {busy === "refund-sent" ? <Loader2 className="animate-spin" /> : <Check />} Refund sent
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
        {msg && <p className={msg.ok ? "text-emerald-700" : "text-destructive"}>{msg.text}</p>}
      </CardContent>
    </Card>
  );
}
