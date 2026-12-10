import "server-only";

export const DEFAULT_TZ = "Asia/Dhaka";

/** A valid IANA zone name, else Asia/Dhaka (backend/src/dates.rs parse_tz). */
export function parseTz(name: string | null | undefined): string {
  try {
    if (name) {
      new Intl.DateTimeFormat("en-US", { timeZone: name });
      return name;
    }
  } catch {}
  return DEFAULT_TZ;
}

/** Overridable clock for tests (LAKEVIEW_NOW=2030-01-10T06:00:00Z, honoured outside production only). */
export function now(): Date {
  const fake = process.env.NODE_ENV !== "production" ? process.env.LAKEVIEW_NOW : undefined;
  return fake ? new Date(fake) : new Date();
}

/** Today's calendar date (YYYY-MM-DD) in a timezone. */
export function todayIn(tz: string, at: Date = now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: parseTz(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

export function addDays(d: string, n: number): string {
  return new Date(toUtc(d) + n * 86_400_000).toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((toUtc(checkOut) - toUtc(checkIn)) / 86_400_000);
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart < bEnd && bStart < aEnd;
}
