import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";

// Public catalogue data (apartments, photos, amenities, reviews, contact settings) changes only
// when the host edits it in Admin, so pages read it from Vercel's data cache instead of waking
// the database on every visit. Any successful admin change clears it (see `route`), and it is
// refreshed every 5 minutes anyway.
export const CATALOG_TAG = "catalog";
const REVALIDATE_SECS = 300;

/** Cache `fn` under `key`. Outside Next (tests, scripts) it simply runs `fn`. */
export function cached<T>(key: string, fn: () => Promise<T>): () => Promise<T> {
  const wrapped = unstable_cache(fn, ["v1", key], { revalidate: REVALIDATE_SECS, tags: [CATALOG_TAG] });
  return async () => {
    try {
      return await wrapped();
    } catch (e) {
      if (e instanceof Error && /incrementalCache|static generation store|invariant/i.test(e.message)) return fn();
      throw e;
    }
  };
}

/** Drop the cached catalogue: the next visit reads fresh data. */
export function catalogChanged() {
  try {
    revalidateTag(CATALOG_TAG, { expire: 0 });
  } catch {
    // outside a request (tests): nothing is cached
  }
}
