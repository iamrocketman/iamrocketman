"use client";

import { useEffect } from "react";
import { MessageCircle } from "lucide-react";
import { reportClientError } from "@/lib/report-client";
import { whatsappLink } from "@/lib/whatsapp";

// The host's number is written here because Admin's settings may be what could not be loaded.
const HOST = "8801572900848";

export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!error.digest) reportClientError(error); // with a digest: a server error, already reported there
  }, [error]);
  return (
    <div className="container-page py-24 text-center">
      <p className="eyebrow">Sorry</p>
      <h1 className="mt-3 text-4xl font-extrabold">This page can&apos;t load right now</h1>
      <p className="mt-3 text-charcoal/70">Please try again in a few minutes, or ask us on WhatsApp and we&apos;ll tell you which dates are free.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="btn btn-dark">Try again</button>
        <a href={whatsappLink(HOST, "Hello Lakeview Stay, which dates are free?")!} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
          <MessageCircle className="size-4" /> Ask on WhatsApp
        </a>
      </div>
    </div>
  );
}
