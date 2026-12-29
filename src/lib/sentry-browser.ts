import { captureException, init } from "@sentry/nextjs";
import { sentryReady } from "./report-client";
import { sentryOptions } from "./sentry-options";

/** Loaded on its own, after the page (see src/instrumentation-client.ts). */
export function start() {
  init(sentryOptions);
  sentryReady((e) => captureException(e));
}
