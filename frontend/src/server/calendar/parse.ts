import "server-only";
import { addDays, parseTz } from "../dates";

// Strict, minimal iCalendar VEVENT parser (backend/src/calendar/parse.rs). All-day DATE values
// are taken literally; DATE-TIME values become calendar dates in the property timezone.
// Output ranges are half-open [start, end).

export type ParsedEvent = { uid: string; summary: string; start: string; end: string };
export class ICalParseError extends Error {}

type Prop = { name: string; params: Map<string, string>; value: string };

function unfold(text: string): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) out[out.length - 1] += line.slice(1);
    else out.push(line);
  }
  return out;
}

function parseLine(line: string): Prop | null {
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [name, ...parts] = line.slice(0, colon).split(";");
  const params = new Map<string, string>();
  for (const p of parts) {
    const i = p.indexOf("=");
    if (i >= 0) params.set(p.slice(0, i).toUpperCase(), p.slice(i + 1).replace(/^"+|"+$/g, ""));
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

function unescapeText(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") {
      const n = s[++i];
      if (n === "n" || n === "N") out += "\n";
      else if (n !== undefined) out += n;
    } else out += s[i];
  }
  return out;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Offset (ms) of `tz` at instant `t`: local wall time minus UTC. */
function tzOffset(t: number, tz: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}

/** The earliest instant whose wall time in `tz` is `wall` (ms as if UTC); null if it doesn't exist. */
function zonedToUtc(wall: number, tz: string): number | null {
  const offs = new Set([tzOffset(wall - 86_400_000, tz), tzOffset(wall, tz), tzOffset(wall + 86_400_000, tz)]);
  const ok = [...offs].map((o) => wall - o).filter((t) => t + tzOffset(t, tz) === wall);
  return ok.length ? Math.min(...ok) : null;
}

function dateIn(t: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

function validYmd(y: number, m: number, d: number) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function parseDateValue(p: Prop, tz: string): string {
  const v = p.value.trim();
  const dateOnly = p.params.get("VALUE")?.toUpperCase() === "DATE" || /^\d{8}$/.test(v);
  if (dateOnly) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (!m || !validYmd(+m[1], +m[2], +m[3])) throw new ICalParseError(`Bad DATE value "${v}"`);
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const utc = v.endsWith("Z");
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(utc ? v.slice(0, -1) : v);
  if (!m || !validYmd(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) throw new ICalParseError(`Bad DATE-TIME value "${v}"`);
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  let instant: number | null;
  if (utc) instant = wall;
  else {
    const tzid = p.params.get("TZID");
    const zone = tzid && parseTz(tzid) === tzid ? tzid : tz;
    instant = zonedToUtc(wall, zone);
    if (instant === null) throw new ICalParseError(`Nonexistent local time "${v}"`);
  }
  return dateIn(instant, tz);
}

function parseDurationDays(v: string): number | null {
  const s = v.trim();
  if (!s.startsWith("P")) return null;
  const date = s.slice(1).split("T")[0];
  let days = 0;
  let num = "";
  for (const c of date) {
    if (/\d/.test(c)) num += c;
    else {
      if (!num) return null;
      const n = Number(num);
      num = "";
      if (c === "W") days += n * 7;
      else if (c === "D") days += n;
      else return null;
    }
  }
  return days;
}

export function parseIcs(text: string, propertyTz: string): { events: ParsedEvent[]; warnings: string[] } {
  if (!text.toUpperCase().includes("BEGIN:VCALENDAR")) throw new ICalParseError("Response is not an iCalendar feed (missing BEGIN:VCALENDAR)");
  const tz = parseTz(propertyTz);
  const warnings: string[] = [];
  const byUid = new Map<string, ParsedEvent>(); // insertion order = first seen; duplicates: last wins
  let cur: Prop[] | null = null;
  let depth = 0;
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      cur = [];
      depth = 0;
      continue;
    }
    if (cur && upper.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (cur) {
        try {
          const ev = toEvent(cur, tz, warnings);
          if (ev) byUid.set(ev.uid, ev);
        } catch (e) {
          warnings.push(e instanceof Error ? e.message : String(e));
        }
      }
      cur = null;
      continue;
    }
    if (cur && upper.startsWith("END:")) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (cur && depth === 0) {
      const p = parseLine(line);
      if (p) cur.push(p);
    }
  }
  return { events: [...byUid.values()], warnings };
}

function toEvent(props: Prop[], tz: string, warnings: string[]): ParsedEvent | null {
  const get = (n: string) => props.find((p) => p.name === n);
  if (get("STATUS")?.value.trim().toUpperCase() === "CANCELLED") return null;
  const dtstart = get("DTSTART");
  if (!dtstart) throw new ICalParseError("VEVENT without DTSTART skipped");
  const start = parseDateValue(dtstart, tz);
  const dtend = get("DTEND");
  const dur = get("DURATION");
  let end: string;
  if (dtend) end = parseDateValue(dtend, tz);
  else if (dur) {
    const d = parseDurationDays(dur.value);
    end = addDays(start, d !== null && d > 0 ? d : 1);
  } else end = addDays(start, 1);
  if (end <= start) end = addDays(start, 1);
  const uidRaw = get("UID")?.value.trim() ?? "";
  if (get("RRULE")) warnings.push(`Recurring event ${uidRaw} imported as a single occurrence`);
  const summary = [...unescapeText(get("SUMMARY")?.value ?? "")].slice(0, 300).join("");
  const uid = uidRaw || `nouid-${start}-${end}-${summary}`;
  return { uid: [...uid].slice(0, 500).join(""), summary, start, end };
}

// ---- export (no guest personal data: the URL is shared with Airbnb) ----

export type ExportEvent = { uid: string; start: string; end: string; summary: string; stamp: Date };

const escapeText = (s: string) => s.replaceAll("\\", "\\\\").replaceAll(";", "\;").replaceAll(",", "\\,").replaceAll("\r\n", "\\n").replaceAll("\n", "\\n");

/** Fold lines longer than 75 octets, never splitting a UTF-8 character. */
function fold(line: string): string {
  if (Buffer.byteLength(line) <= 75) return line;
  let out = "";
  let len = 0;
  let first = true;
  for (const ch of line) {
    const l = Buffer.byteLength(ch);
    if (len + l > (first ? 75 : 74)) {
      out += "\r\n ";
      len = 0;
      first = false;
    }
    out += ch;
    len += l;
  }
  return out;
}

const ymd = (d: string) => d.replaceAll("-", "");
const stamp = (t: Date) =>
  `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}Z`;

export function buildIcs(calendarName: string, events: ExportEvent[]): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lakeview Stay//Availability Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp(e.stamp)}`, `DTSTART;VALUE=DATE:${ymd(e.start)}`, `DTEND;VALUE=DATE:${ymd(e.end)}`,
      `SUMMARY:${escapeText(e.summary)}`, "TRANSP:OPAQUE", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
