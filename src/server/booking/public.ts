import "server-only";
import { addDays, todayIn } from "../dates";
import { cached, DATES_TAG } from "../cache";
import { report } from "../report";
import { publicDates, type DateRange, type PublicHold } from "./availability";

/** How far ahead the public calendar goes. */
export const PUBLIC_DAYS = 400;
/** A cached copy older than this is only used when the database cannot be reached. */
const MAX_AGE_MS = 10 * 60_000;
/** After a failed read, leave the database alone for this long, so visitors don't queue up behind it. */
const REST_MS = 10_000;

/** `holds` is missing from copies cached before holds existed. */
type Copy = { from: string; unavailable: DateRange[]; holds?: PublicHold[]; checkedAt: string };

/**
 * Booked dates for the public pages.
 * `known: false` = no copy at all: the page must say so, never show the dates as free.
 * `holds`        = dates other visitors are booking right now; each is free again after its `until`.
 * `stale: true`  = the database is unreachable and this is the last good copy, from `checkedAt`.
 */
export type PublicAvailability = { today: string; unavailable: DateRange[]; holds: PublicHold[]; known: boolean; stale: boolean; checkedAt: string | null };

const reading = new Map<string, Promise<Copy>>();
let restUntil = 0;

/** Read the dates from the database; visitors who arrive meanwhile share the same read. */
function readDates(propertyId: string, tz: string): Promise<Copy> {
  const running = reading.get(propertyId);
  if (running) return running;
  if (Date.now() < restUntil) return Promise.reject(new Error("database resting after a failed read"));
  const p = (async () => {
    try {
      const checkedAt = new Date().toISOString();
      const from = todayIn(tz);
      return { from, ...(await publicDates(propertyId, from, addDays(from, PUBLIC_DAYS))), checkedAt };
    } catch (e) {
      restUntil = Date.now() + REST_MS;
      report("dates", e);
      console.error("could not read dates:", e instanceof Error ? e.message : e);
      throw e;
    } finally {
      reading.delete(propertyId);
    }
  })();
  reading.set(propertyId, p);
  return p;
}

export async function availabilityFor(propertyId: string, tz: string): Promise<PublicAvailability> {
  const today = todayIn(tz);
  // Holds are checked against the clock here, so a cached copy never keeps one past its time.
  const holds = (c: Copy) => (c.holds ?? []).filter((h) => Date.parse(h.until) > Date.now());
  const answer = (c: Copy, stale: boolean) => ({ today, unavailable: c.unavailable.filter((r) => r.end > today), holds: holds(c), known: true, stale, checkedAt: c.checkedAt });
  const copy = await cached(`dates:${propertyId}`, () => readDates(propertyId, tz), DATES_TAG)().catch(() => null);
  if (copy && Date.now() - Date.parse(copy.checkedAt) < MAX_AGE_MS) return answer(copy, false);
  // No copy, or an old one (a quiet spell with no visitors to refresh it): read live.
  try {
    return answer(await readDates(propertyId, tz), false);
  } catch {
    return copy ? answer(copy, true) : { today, unavailable: [], holds: [], known: false, stale: false, checkedAt: null };
  }
}

/** For tests. */
export function resetDateReads() {
  restUntil = 0;
  reading.clear();
}
