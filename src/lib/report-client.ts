import { SENTRY_DSN } from "./sentry-options";

const waiting: unknown[] = [];
let send: ((e: unknown) => void) | null = null;

/** Report an error caught by an error page. Kept until Sentry has loaded; does nothing when it is off. */
export function reportClientError(e: unknown) {
  if (!SENTRY_DSN) return;
  if (send) send(e);
  else if (waiting.length < 10) waiting.push(e);
}

export function sentryReady(capture: (e: unknown) => void) {
  send = capture;
  waiting.splice(0).forEach(capture);
}
