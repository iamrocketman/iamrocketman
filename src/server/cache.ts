import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";
import { databaseDown } from "./errors";
import { report } from "./report";

// What the public pages show is read from Vercel's data cache instead of waking the database
// on every visit. Two tags:
//   catalog  apartments, photos, amenities, reviews, contact settings: only change in Admin
//   dates    booked and blocked dates: change with bookings, payments, blocks and the Airbnb sync
// A change clears its tag at once (see `route` and calendar/sync.ts); entries are also refreshed
// every 5 minutes. If the database is down when a refresh is due, the last good copy keeps being served.
export const CATALOG_TAG = "catalog";
export const DATES_TAG = "dates";
const REVALIDATE_SECS = 300;

/** Cache `fn` under `key`. Outside Next (tests, scripts) it simply runs `fn`. */
export function cached<T>(key: string, fn: () => Promise<T>, tag: string = CATALOG_TAG): () => Promise<T> {
  const wrapped = unstable_cache(fn, ["v1", key], { revalidate: REVALIDATE_SECS, tags: [tag] });
  return async () => {
    try {
      return await wrapped();
    } catch (e) {
      if (e instanceof Error && /incrementalCache|static generation store|invariant/i.test(e.message)) return fn();
      throw e;
    }
  };
}

function clear(tag: string) {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {
    // outside a request (tests): nothing is cached
  }
}

/** `read`, or the saved copy when the database cannot be reached and nothing is cached. */
export async function orSaved<T>(read: Promise<T>, saved: () => T | null | undefined): Promise<T> {
  try {
    return await read;
  } catch (e) {
    const copy = databaseDown(e) ? saved() : null;
    if (copy == null) throw e;
    report("saved-copy", e);
    console.error("database unavailable, using the saved copy:", e instanceof Error ? e.message : e);
    return copy;
  }
}

/** Drop the cached catalogue: the next visit reads fresh data. */
export const catalogChanged = () => clear(CATALOG_TAG);

/** Drop the cached booked dates: the next visit reads them live. */
export const datesChanged = () => clear(DATES_TAG);
