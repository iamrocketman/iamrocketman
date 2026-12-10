import "server-only";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import type { LookupFunction } from "node:net";

// SSRF-safe calendar download (backend/src/calendar/fetch.rs): https only, port 443, no
// credentials, every resolved address must be public (checked at connect time, so DNS
// rebinding can't slip through), manual redirects (max 3, each re-validated), 2 MB cap.

export const MAX_BYTES = 2 * 1024 * 1024;

export class FeedFetchError extends Error {}

// Private, reserved and special-purpose ranges. BlockList applies the IPv4 rules to IPv4-mapped
// IPv6 addresses (::ffff:10.0.0.1) too. The whole NAT64 /96 is refused (stricter than Rust).
const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32],
] as const) blocked.addSubnet(ip, bits, "ipv6");

export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  if (net.isIPv6(ip)) return !blocked.check(ip, "ipv6");
  return false;
}

export function validateUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new FeedFetchError("Invalid URL");
  }
  if (u.protocol !== "https:") throw new FeedFetchError("Only https:// calendar URLs are allowed");
  if (u.port && u.port !== "443") throw new FeedFetchError("Non-standard ports are not allowed");
  if (u.username || u.password) throw new FeedFetchError("Credentials in URLs are not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new FeedFetchError("Invalid URL");
  if (net.isIP(host) && !isPublicIp(host)) throw new FeedFetchError("Calendar host is a private or reserved address");
  return u;
}

const publicOnlyLookup: LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "", 4);
    if (!addrs.length) return cb(new Error(`could not resolve ${hostname}`), "", 4);
    if (!addrs.every((a) => isPublicIp(a.address))) return cb(new Error(`${hostname} resolves to a private or reserved address`), "", 4);
    if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
};

function getOnce(u: URL): Promise<{ status: number; location?: string; body?: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      u,
      {
        method: "GET",
        lookup: publicOnlyLookup,
        agent: false,
        timeout: 15_000,
        headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "user-agent": "LakeviewStay-CalendarSync/1.0" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location });
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new FeedFetchError(`Calendar feed returned HTTP ${status}`));
        }
        if (Number(res.headers["content-length"] ?? 0) > MAX_BYTES) {
          res.destroy();
          return reject(new FeedFetchError("Calendar feed is too large"));
        }
        const chunks: Buffer[] = [];
        let n = 0;
        res.on("data", (c: Buffer) => {
          n += c.length;
          if (n > MAX_BYTES) {
            res.destroy();
            reject(new FeedFetchError("Calendar feed is too large"));
          } else chunks.push(c);
        });
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", () => reject(new FeedFetchError("Calendar feed download failed")));
      },
    );
    req.on("timeout", () => req.destroy(new FeedFetchError("Calendar feed timed out")));
    req.on("error", (e) =>
      reject(e instanceof FeedFetchError ? e : new FeedFetchError(`Could not reach calendar feed (${e.message || "connection failed"})`)),
    );
    req.end();
  });
}

export async function fetchCalendarText(raw: string): Promise<string> {
  let url = validateUrl(raw);
  for (let i = 0; i <= 3; i++) {
    const r = await getOnce(url);
    if (r.body !== undefined) return r.body;
    if (!r.location) throw new FeedFetchError(`Redirect without location (HTTP ${r.status})`);
    let next: URL;
    try {
      next = new URL(r.location, url);
    } catch {
      throw new FeedFetchError("Bad redirect");
    }
    url = validateUrl(next.toString());
  }
  throw new FeedFetchError("Too many redirects");
}

/** Show a feed URL without its secret parts. */
export function maskUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const path = decodeURIComponent(u.pathname);
    const shown = [...path].length > 18 ? `${[...path].slice(0, 14).join("")}…` : path;
    return `${u.protocol}//${u.hostname}${shown}${u.search ? "?…" : ""}`;
  } catch {
    return "(invalid URL)";
  }
}
