import "server-only";
import type { Errors } from "./errors";

/** Trim and strip control characters (keeps \n and \t). */
export function clean(s: string | null | undefined): string {
  return (s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "").trim();
}

const len = (s: string) => [...s].length;

export function text(e: Errors, field: string, v: string | null | undefined, min: number, max: number): string {
  const s = clean(v);
  const n = len(s);
  if (n < min) e.add(field, min <= 1 ? "This field is required" : `Must be at least ${min} characters`);
  else if (n > max) e.add(field, `Must be at most ${max} characters`);
  return s;
}

export function optText(e: Errors, field: string, v: string | null | undefined, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = text(e, field, v, 0, max);
  return s ? s : null;
}

export function email(e: Errors, field: string, v: string | null | undefined): string {
  const s = clean(v).toLowerCase();
  const at = s.indexOf("@");
  const l = at >= 0 ? s.slice(0, at) : "";
  const d = at >= 0 ? s.slice(at + 1) : "";
  const valid = s.length <= 200 && at >= 0 && !!l && d.includes(".") && !d.startsWith(".") && !d.endsWith(".") && !/\s/.test(s);
  if (!valid) e.add(field, "Enter a valid email address");
  return s;
}

export function phone(e: Errors, field: string, v: string | null | undefined): string {
  const s = clean(v).replace(/[ \-()]/g, "");
  const digits = s.startsWith("+") ? s.slice(1) : s;
  if (digits.length < 8 || digits.length > 15 || !/^\d+$/.test(digits)) e.add(field, "Enter a valid phone number, e.g. +8801XXXXXXXXX");
  return s;
}

/** Strict YYYY-MM-DD calendar date (rejects 2026-02-30). Returns the normalised string or null. */
export function date(e: Errors, field: string, v: string | null | undefined): string | null {
  const d = parseDate(v);
  if (!d) e.add(field, "Enter a valid date (YYYY-MM-DD)");
  return d;
}

export function parseDate(v: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((v ?? "").trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function intRange(e: Errors, field: string, v: number, min: number, max: number): number {
  if (!Number.isFinite(v) || v < min || v > max) e.add(field, `Must be between ${min} and ${max}`);
  return v;
}
