import "server-only";
import { after } from "next/server";
import { ApiError, toApiError } from "./errors";
import { csrfCheck } from "./security";
import { catalogChanged, datesChanged } from "./cache";
import { allow } from "./throttle";
import { config } from "./env";

/**
 * Per-visitor ceiling on every API call (page loads included: pages call the API in-process).
 * Generous, because many mobile users in Bangladesh share one carrier IP; it only stops floods.
 */
const PER_IP_PER_MINUTE = 600;

type Ctx<P> = { params: Promise<P> };

/**
 * Wrap a route handler: CSRF origin check for state-changing methods, JSON for plain return
 * values, and the API error contract for anything thrown.
 */
export function route<P = Record<string, never>>(fn: (req: Request, params: P) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    let res: Response;
    try {
      const ipHeader = config.clientIpHeader;
      const ip = ipHeader ? req.headers.get(ipHeader)?.split(",")[0]?.trim().slice(0, 64) : null;
      if (ip && !allow(`ip:${ip}`, PER_IP_PER_MINUTE, 60_000))
        throw ApiError.tooMany("Too many requests. Please wait a minute and try again.");
      csrfCheck(req);
      const out = await fn(req, await ctx.params);
      res = out instanceof Response ? out : Response.json(out ?? null);
      // An admin change (apartment, photos, reviews, settings...) may touch what the public pages show.
      if (req.method !== "GET" && res.ok) {
        const { pathname } = new URL(req.url);
        if (pathname.startsWith("/api/admin/")) catalogChanged();
        // Bookings, payments, cancellations, date changes and blocks all move the booked dates.
        datesChanged();
      }
    } catch (e) {
      const err = toApiError(e);
      res = Response.json(err.body(), { status: err.status });
    }
    return withHeaders(req, res);
  };
}

/** Private (account/admin) answers are never cached; nothing is MIME-sniffed. */
function withHeaders(req: Request, res: Response): Response {
  try {
    const path = new URL(req.url).pathname;
    if ((path.startsWith("/api/account/") || path.startsWith("/api/admin/"))) res.headers.set("cache-control", "no-store");
    if (!res.headers.has("x-content-type-options")) res.headers.set("x-content-type-options", "nosniff");
    return res;
  } catch {
    return res; // immutable headers (should not happen for responses we build)
  }
}

/** Parse a JSON body; malformed or missing JSON is a 400. */
export async function body<T>(req: Request, maxBytes = 256 * 1024): Promise<T> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().includes("application/json")) throw ApiError.badRequest("Expected a JSON body");
  const raw = await req.text();
  if (raw.length > maxBytes) throw new ApiError(413, "TOO_LARGE", "That upload is too large. Please choose a smaller photo (max 5 MB).");
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    throw ApiError.badRequest(`Invalid request body: ${(e instanceof Error ? e.message : "parse error").slice(0, 200)}`);
  }
}

/** JSON response with extra headers (e.g. Set-Cookie). */
export function json(data: unknown, init: { status?: number; headers?: Record<string, string | string[]> } = {}): Response {
  const h = new Headers({ "content-type": "application/json" });
  for (const [k, v] of Object.entries(init.headers ?? {})) for (const x of Array.isArray(v) ? v : [v]) h.append(k, x);
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers: h });
}

/** A required string field of a parsed body (400, like a serde decode error, when missing). */
export function str(b: unknown, key: string): string {
  const v = (b as Record<string, unknown> | null)?.[key];
  if (typeof v !== "string") throw ApiError.badRequest(`Invalid request body: missing or invalid field \`${key}\``);
  return v;
}

/** An optional string field (null when absent). */
export function optStr(b: unknown, key: string): string | null {
  const v = (b as Record<string, unknown> | null)?.[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw ApiError.badRequest(`Invalid request body: invalid field \`${key}\``);
  return v;
}

export const bytes = (s: string) => Buffer.byteLength(s, "utf8");
export const chars = (s: string) => [...s].length;

const pendingLater: Promise<unknown>[] = [];

/**
 * Run work after the response is sent (Next's `after()`); notifications use this so the guest
 * never waits for email. Outside a request (tests, scripts) it runs now and can be awaited
 * with `flushLater()`.
 */
export function later(fn: () => Promise<unknown>) {
  try {
    after(fn);
  } catch {
    pendingLater.push(fn().catch((e) => console.error("background task failed:", e instanceof Error ? e.message : e)));
  }
}

export async function flushLater() {
  while (pendingLater.length) await Promise.all(pendingLater.splice(0));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID path segment (400 otherwise). */
export function uuid(v: string, what = "id"): string {
  if (!UUID_RE.test(v)) throw ApiError.badRequest(`Invalid URL: ${what} is not a valid id`);
  return v.toLowerCase();
}
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
