import "server-only";
import { after } from "next/server";
import { SENTRY_DSN } from "@/lib/sentry-options";
import { allow } from "./throttle";

/**
 * Tell Sentry about a failure the code has handled (so nothing else would report it).
 * The visitor never waits for it, and the same failure is sent at most once in 5 minutes per
 * instance: an outage must not use up the month's allowance.
 */
export function report(where: string, e: unknown) {
  if (!SENTRY_DSN) return;
  const error = e instanceof Error ? e : new Error(String(e));
  const code = (e as { code?: unknown } | null)?.code;
  if (!allow(`report:${where}:${typeof code === "string" ? code : error.message.slice(0, 80)}`, 1, 5 * 60_000)) return;
  const send = async () => {
    try {
      const Sentry = await import("@sentry/nextjs");
      Sentry.captureException(error, { tags: { where, ...(typeof code === "string" ? { code } : {}) } });
      await Sentry.flush(2000);
    } catch (err) {
      console.error("could not report to Sentry:", err instanceof Error ? err.message : err);
    }
  };
  try {
    after(send);
  } catch {
    void send(); // outside a request
  }
}
