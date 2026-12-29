import type { Instrumentation } from "next";
import { SENTRY_DSN, sentryOptions } from "@/lib/sentry-options";

export async function register() {
  if (!SENTRY_DSN || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(sentryOptions);
}

/** Errors that escape a page or route. API failures are reported where they happen (src/server/report.ts). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (!SENTRY_DSN || process.env.NEXT_RUNTIME !== "nodejs") return;
  const code = (err as { body?: { code?: string } | null } | null)?.body?.code;
  if (code) return; // our own API's answer: already reported, or not a fault
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(err, { ...request, headers: {} }, context);
  await Sentry.flush(2000);
};
