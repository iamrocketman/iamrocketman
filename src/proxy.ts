import { NextResponse, type NextRequest } from "next/server";

/** Guest account pages anyone may open (signed in or not). */
const PUBLIC_ACCOUNT = new Set(["/account/login", "/account/signup", "/account/verify", "/account/forgot", "/account/reset"]);

/** Admin files that must load without a session (sign-in page, and the PWA files: a service
 * worker whose script URL redirects cannot be registered). */
const ADMIN_PUBLIC = new Set(["/admin/login", "/admin/sw.js", "/admin/manifest.webmanifest", "/admin/icon-192.png", "/admin/icon-512.png", "/admin/badge-96.png"]);

/** Short-link subdomains: <name>.lakeviewstay.space forwards to that page on the bare domain
 * (https://lakeviewstay.space), worked out from the request's own host so it never depends on www.
 * Each one also needs adding to the Vercel project and a CNAME at the DNS host. */
const SHORT_LINKS: Record<string, string> = {
  apartments: "/properties",
  reviews: "/reviews",
  booking: "/booking/status",
  location: "/#location",
  faq: "/#faq",
  account: "/account",
};

/**
 * Optimistic redirect only: sends visitors without a session cookie to the right login page.
 * Real authorisation happens in the API route handlers on every request.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // admin.<domain> is the admin panel's own address: its home page opens the panel.
  if (pathname === "/") {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
    const short = SHORT_LINKS[host.split(".")[0]];
    // 307, not 308: browsers don't cache it forever, so a short link can be repointed later.
    if (short) return NextResponse.redirect(`https://${host.split(":")[0].split(".").slice(1).join(".")}${short}`, 307);
    if (!host.startsWith("admin.")) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    return NextResponse.redirect(url);
  }
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  if (isAdmin ? ADMIN_PUBLIC.has(pathname) : PUBLIC_ACCOUNT.has(pathname)) return NextResponse.next();
  const cookie = isAdmin ? "lakeviewstay_session" : "lakeviewstay_guest";
  if (!request.cookies.has(cookie)) {
    const url = request.nextUrl.clone();
    url.pathname = isAdmin ? "/admin/login" : "/account/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/", "/admin", "/admin/:path*", "/account", "/account/:path*"] };
