// Save the public catalogue (apartments, prices, reviews, contact details) from the live site into
// src/server/snapshot.json. The site falls back to it only when the database cannot be reached AND
// nothing is cached, e.g. a deploy during an outage. Public data only; booked dates are never in it.
//
//   npm run snapshot        (after changing prices, photos or reviews in Admin)
import { writeFileSync } from "node:fs";
import path from "node:path";

const site = process.env.SNAPSHOT_FROM ?? "https://lakeviewstay.space";
const get = async (p) => {
  const r = await fetch(`${site}${p}`);
  if (!r.ok) throw new Error(`${p} answered ${r.status}: snapshot left as it was`);
  return r.json();
};
const [properties, reviews, amenities, settings] = await Promise.all(["/api/properties", "/api/reviews?all=1", "/api/amenities", "/api/settings"].map(get));
if (!properties.length) throw new Error("no apartments: snapshot left as it was");
writeFileSync(path.join(import.meta.dirname, "..", "src", "server", "snapshot.json"), `${JSON.stringify({ takenAt: new Date().toISOString(), properties, reviews, amenities, settings }, null, 1)}\n`);
console.log(`saved ${properties.length} apartments, ${reviews.length} reviews, ${amenities.length} amenities`);
