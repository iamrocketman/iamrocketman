import { SENTRY_DSN } from "@/lib/sentry-options";
import { reportClientError } from "@/lib/report-client";

// Sentry's code loads after the page, so it never delays it. Errors from before that are kept and sent then.
if (SENTRY_DSN) {
  const early = (e: ErrorEvent | PromiseRejectionEvent) => reportClientError("error" in e ? e.error ?? e.message : e.reason);
  window.addEventListener("error", early);
  window.addEventListener("unhandledrejection", early);
  const load = () =>
    import("@/lib/sentry-browser")
      .then((m) => {
        window.removeEventListener("error", early);
        window.removeEventListener("unhandledrejection", early);
        m.start();
      })
      .catch(() => {}); // blocked or offline: the site works without it
  if (document.readyState === "complete") load();
  else window.addEventListener("load", load, { once: true });
}
