"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check, Copy, KeyRound, Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorNote, fmtDateTime, Loading, PageHeader, useAction, useLoad } from "@/components/admin/kit";
import { api, type Schemas } from "@/lib/client";
import { usePoll } from "../../Inbox";

type Phone = Schemas["SmsPhone"];

const APP = "https://github.com/bogkonstantin/android_income_sms_gateway_webhook/releases";
/** Only "money received" messages leave the phone: codes and personal messages stay on it. */
const FILTER = String.raw`(?i)^\s*(you have received|money received)`;

function Setting({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {} // no clipboard access: the text can still be selected
  }
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-md bg-muted px-3 py-2 text-xs">{value}</code>
        <Button size="sm" variant="outline" onClick={copy} aria-label={`Copy ${label}`}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}</Button>
      </div>
    </div>
  );
}

export default function AutomaticPage() {
  const { data, error, reload, setData } = useLoad<Phone>("/api/admin/sms-phone");
  const act = useAction();
  usePoll(reload);

  async function change(method: "POST" | "DELETE", question?: string) {
    if (question && !confirm(question)) return;
    const r = await act.run(method, () => api<Phone>("/api/admin/sms-phone", { method }));
    if (r) setData(r);
  }

  return (
    <div className="max-w-2xl space-y-5">
      <Link href="/admin/payments" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Payments</Link>
      <PageHeader
        title="Automatic checking"
        description="The Android phone that gets your bKash, Nagad and Upay SMS can pass them on to this site. When the TrxID, amount, wallet and sender number all match what the guest entered, the booking is confirmed and the guest is emailed without you doing anything. Anything else waits for you in Payments."
      />
      <ErrorNote>{error ?? act.error}</ErrorNote>
      {!data ? !error && <Loading /> : !data.key ? (
        <Button disabled={!!act.busy} onClick={() => change("POST")}>{act.busy ? <Loader2 className="animate-spin" /> : <Smartphone />} Set up my phone</Button>
      ) : (
        <>
          <p role="status" className={`rounded-lg p-3 text-sm ${data.seenAt ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
            {data.seenAt
              ? `Last SMS from your phone: ${fmtDateTime(data.seenAt)}. ${data.seenPayment ? "It was read as a payment." : "It was not read as a payment."}`
              : "Nothing has arrived from your phone yet."}
          </p>
          <Card>
            <CardContent>
              <ol className="list-decimal space-y-2 pl-5 text-sm">
                <li>On the phone, install <a href={APP} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Incoming SMS to URL Forwarder</a>, version 2.4 or newer. It is free and open source, and is not on Google Play.</li>
                <li>Let it read SMS, and turn off battery saving for it so that Android does not stop it.</li>
                <li>Add one rule with the settings below. If the app already sends SMS to another website, leave that rule as it is: both will work.</li>
                <li>Come back here after the next payment to see that its SMS was read.</li>
              </ol>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4">
              <Setting label="Sender" value="*" />
              <Setting label="Webhook URL" value={data.url} />
              <Setting label="Text filter" value={FILTER} />
              <Setting label="JSON message" value={`{"key":"${data.key}","from":"%from%","text":"%text%"}`} />
              <p className="text-xs text-muted-foreground">Keep the message private: anyone who has the key can fake a payment. Don&apos;t leave the text filter empty: it keeps codes and personal messages on your phone.</p>
            </CardContent>
          </Card>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!!act.busy} onClick={() => change("POST", "Make a new key? The phone stops working until you paste the new message into the app.")}>{act.busy === "POST" ? <Loader2 className="animate-spin" /> : <KeyRound />} Make a new key</Button>
            <Button variant="destructive" disabled={!!act.busy} onClick={() => change("DELETE", "Turn off automatic checking? You will check every payment by hand again.")}>{act.busy === "DELETE" && <Loader2 className="animate-spin" />} Turn off</Button>
          </div>
        </>
      )}
    </div>
  );
}
