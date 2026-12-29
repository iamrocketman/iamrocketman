import type { PostHog } from "posthog-js";
import { cleanDeep, cleanUrl } from "./scrub";

/** PostHog is off, and its code is never loaded, until this is set in Vercel. */
const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";

type Props = Record<string, string | number | boolean | null | undefined>;
/** What is measured on the guest pages. Never pass names, contact details, references or free text. */
export type SiteEvent = "$pageview" | "dates_selected" | "booking_requested" | "booking_failed" | "dates_unknown_shown" | "payment_submitted" | "whatsapp_clicked";

const waiting: [SiteEvent, Props, Date][] = [];
let client: PostHog | null = null;
let loading = false;

const SKIP = new Set(["token", "distinct_id", "$device_id", "$session_id", "$window_id", "$pageview_id", "$insert_id", "uuid", "$lib_version"]);

/** The last step before an event is sent: no secrets from the address, whatever PostHog adds itself. */
export function cleanProperties<T extends Record<string, unknown>>(p: T): T {
  return cleanDeep(p, SKIP);
}

function load() {
  if (loading) return;
  loading = true;
  import("posthog-js/dist/module.slim.no-external")
    .then(({ default: posthog }) => {
      posthog.init(KEY!, {
        api_host: HOST,
        // No cookies and nothing stored on the visitor's phone: each visit counts as a new visitor.
        persistence: "memory",
        person_profiles: "never",
        respect_dnt: true,
        // Only the events above: no click tracking, screen recording, surveys or remote scripts.
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_performance: false,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        disable_session_recording: true,
        disable_surveys: true,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        before_send: (e) => e && { ...e, properties: cleanProperties(e.properties), $set: undefined, $set_once: undefined },
      });
      client = posthog as unknown as PostHog;
      for (const [event, props, at] of waiting.splice(0)) client.capture(event, props, { timestamp: at });
    })
    .catch(() => {}); // blocked or offline: the site works without it
}

/** Record something a guest did. Does nothing when PostHog is off. */
export function track(event: SiteEvent, props: Props = {}) {
  if (!KEY || typeof window === "undefined") return;
  if (client) return void client.capture(event, props);
  if (waiting.length < 50) waiting.push([event, { $current_url: cleanUrl(window.location.href), $pathname: cleanUrl(window.location.pathname), ...props }, new Date()]);
  if (document.readyState === "complete") load();
  else window.addEventListener("load", load, { once: true });
}
