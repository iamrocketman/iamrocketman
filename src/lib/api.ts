/**
 * Server-side access to the API (server components only). The API is this app's own route
 * handlers (src/app/api), so pages call them in-process: no network hop, same validation,
 * same JSON shapes and errors as the browser gets.
 */
import "server-only";
import { cookies, headers as requestHeaders } from "next/headers";
import type { components } from "./api-types";

export type Schemas = components["schemas"];
export type PublicProperty = Schemas["PublicProperty"];
export type PropertyDetail = Schemas["PropertyDetail"];
export type PublicSettings = Schemas["PublicSettings"];
export type AmenityDto = Schemas["AmenityDto"];
export type ReviewDto = Schemas["ReviewDto"];

export const SESSION_COOKIE = "lakeviewstay_session";
/** Guest (customer) account session cookie — separate from the admin one. */
export const GUEST_COOKIE = "lakeviewstay_guest";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Route = [RegExp, string[], () => Promise<{ GET?: unknown }>];

// Every GET a page makes. A path not listed here is a bug: it throws rather than going to the network.
const ROUTES: Route[] = [
  [/^\/api\/properties$/, [], () => import("@/app/api/properties/route")],
  [/^\/api\/properties\/([^/]+)$/, ["slug"], () => import("@/app/api/properties/[slug]/route")],
  [/^\/api\/reviews$/, [], () => import("@/app/api/reviews/route")],
  [/^\/api\/amenities$/, [], () => import("@/app/api/amenities/route")],
  [/^\/api\/settings$/, [], () => import("@/app/api/settings/route")],
  [/^\/api\/auth\/me$/, [], () => import("@/app/api/auth/me/route")],
  [/^\/api\/pay\/([^/]+)$/, ["reference"], () => import("@/app/api/pay/[reference]/route")],
  [/^\/api\/review\/([^/]+)$/, ["reference"], () => import("@/app/api/review/[reference]/route")],
  [/^\/api\/account\/me$/, [], () => import("@/app/api/account/me/route")],
  [/^\/api\/account\/bookings$/, [], () => import("@/app/api/account/bookings/route")],
  [/^\/api\/account\/bookings\/([^/]+)$/, ["reference"], () => import("@/app/api/account/bookings/[reference]/route")],
];

async function dispatch(path: string, headers: Record<string, string>): Promise<Response> {
  const url = new URL(path, "http://internal");
  for (const [re, names, load] of ROUTES) {
    const m = re.exec(url.pathname);
    if (!m) continue;
    const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    const handler = (await load()).GET as Handler;
    // Keep the visitor's address so per-IP rate limits still apply to page loads.
    const h = await requestHeaders();
    for (const k of ["x-forwarded-for", "x-real-ip", "user-agent", "host"]) {
      const v = h.get(k);
      if (v && !(k in headers)) headers[k] = v;
    }
    return handler(new Request(`http://${headers.host ?? "localhost"}${url.pathname}${url.search}`, { headers }), { params: Promise.resolve(params) });
  }
  throw new Error(`apiGet: no handler for ${url.pathname}`);
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: Schemas["ErrorBody"] | null,
  ) {
    super(body?.message ?? `API error ${status}`);
  }
}

/** GET a JSON resource from the API. `auth` forwards the admin session cookie, `guest` the guest one. */
export async function apiGet<T>(path: string, opts: { auth?: boolean; guest?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...opts.headers };
  const name = opts.auth ? SESSION_COOKIE : opts.guest ? GUEST_COOKIE : null;
  if (name) {
    const c = (await cookies()).get(name);
    if (c) headers.cookie = `${name}=${c.value}`;
  }
  const res = await dispatch(path, headers);
  if (!res.ok) {
    let body: Schemas["ErrorBody"] | null = null;
    try {
      body = await res.json();
    } catch {}
    throw new ApiError(res.status, body);
  }
  return (await res.json()) as T;
}

/** Like apiGet but returns null on 404. */
export async function apiGetOrNull<T>(path: string, opts: { auth?: boolean; guest?: boolean } = {}): Promise<T | null> {
  try {
    return await apiGet<T>(path, opts);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
