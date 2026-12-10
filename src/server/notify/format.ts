import "server-only";

export function esc(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** Taka with Indian digit grouping, e.g. ৳12,34,567. */
export function bdt(n: number): string {
  const s = String(Math.abs(Math.trunc(n)));
  const tail = s.slice(-3);
  let head = s.slice(0, -3);
  const groups: string[] = [];
  while (head.length > 2) {
    groups.unshift(head.slice(-2));
    head = head.slice(0, -2);
  }
  if (head) groups.unshift(head);
  groups.push(tail);
  return `${n < 0 ? "-" : ""}৳${groups.join(",")}`;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 5 Jan 2027" for a YYYY-MM-DD date. */
export function longDate(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MO[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
}

/** "5 Jan" for a YYYY-MM-DD date. */
export function shortDate(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  return `${t.getUTCDate()} ${MO[t.getUTCMonth()]}`;
}

function dhakaParts(t: Date) {
  // Asia/Dhaka is UTC+6 with no daylight saving.
  return new Date(t.getTime() + 6 * 3600_000);
}

/** "3:05 PM, Sat 5 Jan" in Dhaka time. */
export function dhakaTime(t: Date): string {
  const d = dhakaParts(t);
  const h = d.getUTCHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}, ${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`;
}

/** "5 Jan 2027, 3:05 PM" in Dhaka time. */
export function dhakaDateTime(t: Date): string {
  const d = dhakaParts(t);
  const h = d.getUTCHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${d.getUTCDate()} ${MO[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
