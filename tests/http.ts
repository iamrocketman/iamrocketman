import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach } from "vitest";
import { pool } from "@/server/db";
import { flushLater } from "@/server/route";
import { resetThrottle } from "@/server/throttle";
import { upsertAdmin } from "@/server/auth";
import { setFeedSource } from "@/server/calendar/sync";
import { FeedFetchError } from "@/server/calendar/fetch";
import type { Captured } from "@/server/notify/mailer";

// Call route handlers in src/app/api the way the browser would (no server needed), like the
// Each test starts from an empty database.

const API = path.resolve(import.meta.dirname, "..", "src", "app");
export const ORIGIN = "http://localhost:3000";

function resolveRoute(urlPath: string): { file: string; params: Record<string, string> } | null {
  const parts = urlPath.split("/").filter(Boolean);
  const walk = (dir: string, i: number, params: Record<string, string>): { file: string; params: Record<string, string> } | null => {
    if (i === parts.length) {
      const f = path.join(dir, "route.ts");
      return existsSync(f) ? { file: f, params } : null;
    }
    const exact = path.join(dir, parts[i]);
    if (existsSync(exact)) {
      const r = walk(exact, i + 1, params);
      if (r) return r;
    }
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const m = d.isDirectory() && /^\[(\w+)\]$/.exec(d.name);
      if (m) {
        const r = walk(path.join(dir, d.name), i + 1, { ...params, [m[1]]: decodeURIComponent(parts[i]) });
        if (r) return r;
      }
    }
    // A catch-all folder ([...name]) takes the rest of the path, after every specific match.
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const m = d.isDirectory() && /^\[\.\.\.(\w+)\]$/.exec(d.name);
      const f = m && path.join(dir, d.name, "route.ts");
      if (m && f && existsSync(f)) return { file: f, params: { ...params, [m[1]]: parts.slice(i).map(decodeURIComponent) as unknown as string } };
    }
    return null;
  };
  return walk(API, 0, {});
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test responses are checked field by field
export type Resp = { status: number; headers: Headers; text: string; json: () => any; cookie: () => string };

export async function call(method: string, url: string, body?: unknown, cookie?: string | null, origin: string | null = ORIGIN, extra: Record<string, string> = {}): Promise<Resp> {
  const u = new URL(url, ORIGIN);
  const r = resolveRoute(u.pathname);
  if (!r) throw new Error(`no route for ${u.pathname}`);
  const mod = await import(/* @vite-ignore */ r.file);
  const handler = mod[method];
  const headers: Record<string, string> = { "x-forwarded-for": "198.51.100.9", ...extra };
  const form = body instanceof FormData;
  if (body !== undefined && !form) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  if (!handler) return { status: 405, headers: new Headers(), text: "", json: () => null, cookie: () => "" };
  const req = new Request(u, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
  const res: Response = await handler(req, { params: Promise.resolve(r.params) });
  await flushLater();
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    text,
    json: () => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
    cookie: () => {
      const set = res.headers.get("set-cookie");
      if (!set || !set.includes("HttpOnly") || !set.includes("SameSite=Lax")) throw new Error(`no session cookie: ${set}`);
      return set.split(";")[0];
    },
  };
}

/** Emails and pushes "sent" during the test. */
export const outbox: Captured = (globalThis.__lakeviewCapture = { emails: [], pushes: [], failNext: 0 });

export function emailTo(to: string, subject: string) {
  const m = [...outbox.emails].reverse().find((e) => e.to === to && e.subject.includes(subject));
  if (!m) throw new Error(`no email to ${to} containing "${subject}" (have: ${outbox.emails.map((e) => `${e.to}: ${e.subject}`).join(" | ")})`);
  return m;
}

/** The token from the `token=` link in that email. */
export function tokenFromEmail(to: string, subject: string) {
  const t = emailTo(to, subject).text;
  return t.slice(t.indexOf("token=") + 6).split(/\s/)[0];
}

const KEEP = new Set(["_sqlx_migrations", "site_settings"]);
let tables: string[] | null = null;

/** No network in tests: calendar feeds are offline unless a test installs its own source. */
export const offlineFeeds = async (): Promise<string> => {
  throw new FeedFetchError("offline");
};

/** A throwaway user of the given role, signed in through the real login route. */
export async function signIn(role: "ADMIN" | "STAFF" = "ADMIN", email = `${role.toLowerCase()}@example.test`): Promise<string> {
  await upsertAdmin(email, "a-long-test-password", role === "ADMIN" ? "Host" : "Co-host");
  await pool().query("UPDATE users SET role = $2 WHERE email = $1", [email, role]);
  const r = await call("POST", "/api/auth/login", { email, password: "a-long-test-password" });
  if (r.status !== 200) throw new Error(`login failed: ${r.status} ${r.text}`);
  return r.cookie();
}

/** Empty every table (except migrations) and reset site settings, before each test. */
export function freshDatabasePerTest() {
  beforeEach(async () => {
    tables ??= (await pool().query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((r) => r.tablename).filter((t: string) => !KEEP.has(t));
    await pool().query(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await pool().query("DELETE FROM site_settings");
    await pool().query("INSERT INTO site_settings (id, business_name) VALUES (1, 'Lakeview Stay')");
    outbox.emails.length = 0;
    outbox.pushes.length = 0;
    outbox.failNext = 0;
    setFeedSource(offlineFeeds);
    resetThrottle();
  });
}
