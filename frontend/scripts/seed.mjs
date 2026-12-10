// Seed: the amenity catalogue and TWO CLEARLY MARKED PLACEHOLDER properties (price 0, so not
// bookable). Edit them in the admin dashboard before going live. Safe to run again: existing
// rows are left unchanged. Run migrations first (npm run db:migrate).
import { randomBytes } from "node:crypto";
import pg from "pg";

const AMENITIES = [
  ["wifi", "Wi-Fi", "Wifi", "Essentials"],
  ["ac", "Air conditioning", "AirVent", "Essentials"],
  ["kitchen", "Kitchen", "CookingPot", "Kitchen"],
  ["fridge", "Refrigerator", "Refrigerator", "Kitchen"],
  ["microwave", "Microwave", "Microwave", "Kitchen"],
  ["washer", "Washing machine", "WashingMachine", "Essentials"],
  ["tv", "TV", "Tv", "Entertainment"],
  ["hot-water", "Hot water", "ShowerHead", "Bathroom"],
  ["generator", "Generator / power backup", "Zap", "Building"],
  ["lift", "Lift", "ArrowUpDown", "Building"],
  ["parking", "Parking", "Car", "Building"],
  ["security", "24/7 security", "ShieldCheck", "Building"],
  ["cctv", "CCTV in common areas", "Cctv", "Building"],
  ["workspace", "Dedicated workspace", "Laptop", "Essentials"],
  ["iron", "Iron", "Shirt", "Essentials"],
  ["linens", "Bed linen & towels", "BedDouble", "Bathroom"],
  ["toiletries", "Basic toiletries", "SprayCan", "Bathroom"],
  ["balcony", "Balcony", "Fence", "Outdoor"],
  ["family", "Family friendly", "Baby", "General"],
  ["self-checkin", "Self check-in", "KeyRound", "General"],
];
const RULES = ["No smoking inside the apartment", "No parties or events", "Please respect neighbours: quiet hours 10 PM – 7 AM"];
const FLORETTA = "House 1, Road 1A, Sector 10, Uttara, Dhaka, Bangladesh";
const PROPERTIES = [
  ["uttara-apartment-1", "Uttara Apartment 1 (placeholder)", 1, "Uttara, Dhaka", "", null],
  ["uttara-apartment-2", "Floretta Apartments, Sector 10", 2, FLORETTA, FLORETTA, [23.879215, 90.387773]],
];

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  for (const [i, [key, name, icon, cat]] of AMENITIES.entries())
    await db.query("INSERT INTO amenities (key, name, icon, category, sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (key) DO NOTHING", [key, name, icon, cat, i]);
  console.log(`${AMENITIES.length} amenities`);
  for (const [slug, name, order, location, address, coords] of PROPERTIES) {
    const { rows } = await db.query(
      `INSERT INTO properties (slug, name, is_placeholder, summary, description, approx_location, address_line, latitude, longitude, nightly_price, house_rules, sort_order, ical_export_token)
       VALUES ($1, $2, TRUE,
               'PLACEHOLDER summary — replace with a one-line description of this apartment.',
               'PLACEHOLDER description. Replace this text in the admin dashboard with an accurate description of the apartment: layout, furnishing, view, building facilities and what makes it comfortable.',
               $3, $4, $5, $6, 0, $7, $8, $9)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [slug, name, location, address, coords?.[0] ?? null, coords?.[1] ?? null, RULES, order, randomBytes(32).toString("base64url")],
    );
    if (rows[0]) {
      await db.query("INSERT INTO property_amenities (property_id, amenity_id) SELECT $1, id FROM amenities WHERE key IN ('wifi','ac','kitchen','hot-water') ON CONFLICT DO NOTHING", [rows[0].id]);
      console.log(`placeholder property created: ${slug} (price 0 = not bookable until you set it)`);
    } else console.log(`property ${slug} exists — left unchanged`);
  }
  console.log("Contact details are empty — fill them in Admin → Settings.");
} finally {
  await db.end();
}
