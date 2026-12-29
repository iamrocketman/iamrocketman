// Nothing private may leave for Sentry or PostHog. Payment, review, email-confirmation and
// password links carry a secret in the address, and errors can quote what a guest typed.

/** Only these survive from a query string: where a visitor came from. */
const KEEP = /^utm_(source|medium|campaign|term|content)$/;

/** An address without its query, hash or booking reference. */
export function cleanUrl(raw: string): string {
  const cut = raw.search(/[?#]/);
  const base = (cut < 0 ? raw : raw.slice(0, cut)).replace(/\/(pay|review|bookings|ical)\/(?!lookup\b)[^/\s]+/gi, "/$1/[hidden]");
  const query = raw.indexOf("?");
  if (query < 0) return base;
  const kept = [...new URLSearchParams(raw.slice(query + 1).split("#")[0])].filter(([k]) => KEEP.test(k)).map(([k, v]) => [k, cleanText(v)]);
  return kept.length ? `${base}?${new URLSearchParams(kept)}` : base;
}

/** Free text without addresses' secrets, emails, phone numbers, connection strings or long tokens. */
export function cleanText(s: string): string {
  return s
    .replace(/\b(postgres(?:ql)?|mysql|redis):\/\/\S+/gi, "[database]")
    .replace(/\bdata:[\w/+.-]+;base64,[\w+/=]+/gi, "[file]")
    .replace(/https?:\/\/[^\s"'<>)]+/gi, cleanUrl)
    .replace(/(^|[\s"'(])(\/[\w%[\]./-]*\?[^\s"'<>)]*)/g, (_, before: string, url: string) => before + cleanUrl(url))
    .replace(/\/(pay|review|bookings)\/(?!lookup\b|\[)[^/\s"'?]+/gi, "/$1/[hidden]")
    .replace(/[\w.+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/gi, "[email]")
    .replace(/\bLS-?[A-Z0-9]{5,}\b/g, "[reference]")
    .replace(/(?<![\w.-])\+?\d(?:[\s-]?\d){9,14}(?![\w-])/g, "[number]")
    .replace(/(?<![\w/-])(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}(?![\w-])/g, (t) => (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(t) ? t : "[token]"));
}

/** Every string inside `v`, cleaned. `skip` names keys to leave as they are (ids the service itself needs). */
export function cleanDeep<T>(v: T, skip: ReadonlySet<string> = new Set(), depth = 0): T {
  if (typeof v === "string") return cleanText(v) as T;
  if (!v || typeof v !== "object" || depth > 12) return v;
  if (Array.isArray(v)) return v.map((x) => cleanDeep(x, skip, depth + 1)) as T;
  if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, skip.has(k) ? x : cleanDeep(x, skip, depth + 1)])) as T;
}
