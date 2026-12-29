import "server-only";
import { TEMPLATES, fill } from "../../../emails/templates.mjs";
import { report } from "../report";
import { esc } from "./format";

// The site's emails use the branded templates in Resend (source: emails/). A queued email keeps
// only the template's name and its values, as JSON in place of the HTML. Resend fills the template in;
// if it refuses (deleted, or an edit there needs a value we don't send), the same design is sent
// from our own copy instead, so a guest always gets the email.

export type Content = { subject: string; html: string; text: string };
export type Values = Record<string, string | null | undefined>;

/** Resend's limit for one value. */
const MAX_VALUE = 2000;

const find = (alias: string) => TEMPLATES.find((t) => t.alias === alias);

/** Resend puts values in as they are, so everything is escaped here; line breaks are kept. */
function safe(v: string): string {
  const html = (s: string) => esc(s).replace(/\r?\n/g, "<br>");
  let s = v;
  while (html(s).length > MAX_VALUE) s = `${s.slice(0, s.length - Math.max(2, Math.ceil((html(s).length - MAX_VALUE) / 6)))}…`;
  return html(s);
}

/** An email made from a template. Empty values use the template's fallback. */
export function branded(alias: string, values: Values): Content {
  const r = render(alias, values);
  if (!r) throw new Error(`no email template called ${alias}`);
  if (r.missing.length) {
    const e = new Error(`${alias} is missing ${r.missing.join(", ")}`);
    if (process.env.NODE_ENV === "test") throw e;
    report("email-template", e);
  }
  return { subject: r.subject, html: JSON.stringify({ template: alias, values }), text: r.text };
}

/** The template and values behind a queued email, or null for plain HTML. */
export function brandedRef(html: string): { template: string; values: Values } | null {
  if (!html.startsWith('{"template":')) return null;
  return JSON.parse(html);
}

export function render(alias: string, values: Values) {
  const t = find(alias);
  if (!t) return null;
  const raw: Record<string, string> = {};
  const variables: Record<string, string> = {};
  const missing: string[] = [];
  for (const v of t.variables as { key: string; fallback_value?: string }[]) {
    const given = values[v.key]?.trim();
    if (!given && v.fallback_value === undefined) missing.push(v.key);
    raw[v.key] = given || (v.fallback_value ?? "—");
    if (given || v.fallback_value === undefined) variables[v.key] = safe(raw[v.key]);
  }
  const html = fill(t.html, Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, safe(v)])));
  // A subject is plain text on one line, so it gets the values unescaped.
  const subject = fill(t.subject, raw).replace(/\s+/g, " ").trim();
  // Resend's own subject is used (and can be edited there) unless escaping would show in it.
  const plainSubject = fill(t.subject, Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, safe(v)]))) === subject;
  return { subject, plainSubject, html, text: toText(html), variables, missing };
}

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&amp;": "&" };

/** The plain-text version: from the heading on, with links written out. */
export function toText(html: string): string {
  return html
    .slice(Math.max(0, html.indexOf("<h1")))
    .replace(/<a href="((?:https?:)[^"]*)"[^>]*>(.*?)<\/a>/g, (_, url: string, label: string) => `${label}: ${url}`)
    .replace(/<\/td><td[^>]*>/g, ": ")
    .replace(/<li[^>]*>/g, "- ")
    .replace(/<br>|<\/(?:p|h1|h2|li|tr|table)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (e) => ENTITIES[e])
    .split("\n").map((l) => l.trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
