import type { ErrorEvent, ExhaustiveDataCollection } from "@sentry/nextjs";
import { cleanDeep } from "./scrub";

/** Sentry is off, and its code is never loaded, until this is set in Vercel. */
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

// By default the SDK also sends request bodies, cookies, headers, IP addresses and query values:
// here that would be ID photos, guest details and payment links. Everything is off. `satisfies`
// makes the build fail if a later version adds a category, until it is decided here too.
const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

const IDS = new Set(["event_id", "trace_id", "span_id", "parent_span_id", "debug_id", "debug_meta", "release", "sdk", "filename", "abs_path", "context_line", "pre_context", "post_context", "modules"]);

/** The last step before an event is sent, whatever put data in it. */
export function cleanEvent<E extends Pick<ErrorEvent, "request" | "user" | "server_name" | "extra">>(event: E): E {
  const e = { ...event };
  delete e.user;
  delete e.server_name;
  if (e.request) e.request = { url: e.request.url, method: e.request.method };
  return cleanDeep(e, IDS);
}

export const sentryOptions = {
  dsn: SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  // Errors only: no performance tracing, no screen recording (both use up the free plan and add weight).
  dataCollection,
  beforeSend: (event: ErrorEvent) => cleanEvent(event),
  ignoreErrors: ["ResizeObserver loop", "Network error — please check your connection.", /^AbortError/, /Load failed|Failed to fetch/],
  denyUrls: [/extensions\//i, /^(chrome|moz|safari-web)-extension:/i],
};
