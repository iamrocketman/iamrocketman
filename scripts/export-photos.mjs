// Write the public apartment photos to public/photos as ready-made WebP files, so showing them
// never reads the database (each photo read counts towards Neon's monthly transfer limit).
// Run it after adding photos in Admin, then commit the new files. Photos not exported still
// work: they come from /api/images/{id}. Files already there are left as they are.
//
//   DATABASE_URL=postgres://... npm run photos:export
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import sharp from "sharp";

const WIDTHS = [384, 828, 1920]; // same as PHOTO_WIDTHS in src/lib/image-loader.ts
const root = path.join(import.meta.dirname, "..");
const dir = path.join(root, "public", "photos");
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const file = (id, w) => path.join(dir, `${id}-${w}.webp`);
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
let added = 0;
try {
  const { rows } = await c.query(
    `SELECT i.id FROM property_images i JOIN properties p ON p.id = i.property_id JOIN image_blobs b ON b.image_id = i.id
      WHERE p.status = 'ACTIVE' ORDER BY i.id`);
  for (const { id } of rows) {
    if (WIDTHS.every((w) => existsSync(file(id, w)))) continue;
    const { data } = (await c.query("SELECT data FROM image_blobs WHERE image_id = $1", [id])).rows[0];
    await Promise.all(WIDTHS.map((width) =>
      sharp(data, { failOn: "none", limitInputPixels: 50_000_000 }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 75 }).toFile(file(id, width))));
    added += 1;
  }
} finally {
  await c.end();
}
const files = new Set(readdirSync(dir));
const ids = [...new Set([...files].map((f) => f.slice(0, 36)))].filter((id) => WIDTHS.every((w) => files.has(`${id}-${w}.webp`))).sort();
writeFileSync(path.join(root, "src", "server", "exported-photos.json"), `${JSON.stringify(ids, null, 1)}\n`);
console.log(`${added} photo(s) exported, ${ids.length} in total`);
