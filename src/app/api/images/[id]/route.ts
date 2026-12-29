import sharp from "sharp";
import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { staticPhoto } from "@/server/properties";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The widths next/image asks for (its default imageSizes + deviceSizes). Any other ?w= is
// rounded up to one of these, so the CDN holds a few copies per photo, not unlimited ones.
const WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];

// Photos never change under the same id (a new upload gets a new id), so every answer is
// cached for a year by browsers and by Vercel's CDN: each size is resized once.
const CACHE = "public, max-age=31536000, s-maxage=31536000, immutable";

export const GET = route<{ id: string }>(async (req, { id }) => {
  if (!UUID.test(id)) throw ApiError.badRequest("Invalid image id");
  // Exported photos are plain files: old links to them never touch the database.
  const file = staticPhoto(id);
  if (file) return new Response(null, { status: 307, headers: { location: file, "cache-control": "public, max-age=3600, s-maxage=86400" } });
  // Only canonical URLs reach the database and the resizer: "?w=" one of WIDTHS, or nothing.
  // Anything else (odd widths, extra parameters meant to dodge the CDN cache) is sent to the
  // canonical URL, which the CDN already holds, so a flood of variations costs us nothing.
  const url = new URL(req.url);
  const raw = url.searchParams.get("w");
  const asked = raw === null ? null : Number(raw);
  const width = asked === null || !Number.isFinite(asked) || asked <= 0 ? null : WIDTHS.find((w) => w >= asked) ?? WIDTHS[WIDTHS.length - 1];
  const canonical = `/api/images/${id.toLowerCase()}${width ? `?w=${width}` : ""}`;
  if (`${url.pathname}${url.search}` !== canonical)
    return new Response(null, { status: 308, headers: { location: canonical, "cache-control": CACHE, "cdn-cache-control": CACHE } });

  const row = await queryOne<{ content_type: string; data: Buffer }>("SELECT content_type, data FROM image_blobs WHERE image_id = $1", [id]);
  if (!row) throw ApiError.notFound("Image");
  const headers = { "cache-control": CACHE, "cdn-cache-control": CACHE, "x-content-type-options": "nosniff" };
  if (!width) return new Response(new Uint8Array(row.data), { headers: { ...headers, "content-type": row.content_type } });
  try {
    // Uploads are at most 8 MB; refuse decompression bombs beyond ~50 megapixels.
    const out = await sharp(row.data, { failOn: "none", limitInputPixels: 50_000_000 })
      .rotate() // respect the phone's EXIF orientation
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
    return new Response(new Uint8Array(out), { headers: { ...headers, "content-type": "image/webp"} });
  } catch {
    // An image sharp cannot read: send the original rather than a broken picture.
    return new Response(new Uint8Array(row.data), { headers: { ...headers, "content-type": row.content_type } });
  }
});
