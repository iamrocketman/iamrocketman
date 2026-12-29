"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client";

/** Last resort, when the page layout itself fails: no styles or fonts to rely on. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    if (!error.digest) reportClientError(error); // with a digest: a server error, already reported there
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "20vh 1.5rem", background: "#F8F4EC", color: "#222" }}>
        <h1>Lakeview Stay can&apos;t load right now</h1>
        <p>Please try again in a few minutes, or ask us on WhatsApp.</p>
        <p><a href="https://wa.me/8801572900848">WhatsApp 01572900848</a></p>
      </body>
    </html>
  );
}
