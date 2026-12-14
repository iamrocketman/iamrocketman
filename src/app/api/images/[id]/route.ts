import sharp from "sharp";
import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The widths next/image asks for (its default imageSizes + deviceSizes). Any other ?w= is
// rounded up to one of these, so the CDN holds a few copies per photo, not unlimited ones.
const WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];

// Photos never change under the same id (a new upload gets a new id), so every answer is
// cached for a year by browsers and by Vercel's CDN: each size is resized once.
const CACHE = "public, max-age=31536000, s-maxage=31536000, immutable";

export const GET = route<{ id: string }>(async (req, { id }) => {
  if (!UUID.test(id)) throw ApiError.badRequest("Invalid image id");
  const row = await queryOne<{ content_type: string; data: Buffer }>("SELECT content_type, data FROM image_blobs WHERE image_id = $1", [id]);
  if (!row) throw ApiError.notFound("Image");
  const headers = { "cache-control": CACHE, "cdn-cache-control": CACHE, "x-content-type-options": "nosniff" };

  const asked = Number(new URL(req.url).searchParams.get("w"));
  if (!Number.isFinite(asked) || asked <= 0) return new Response(new Uint8Array(row.data), { headers: { ...headers, "content-type": row.content_type } });
  const width = WIDTHS.find((w) => w >= asked) ?? WIDTHS[WIDTHS.length - 1];
  try {
    const out = await sharp(row.data, { failOn: "none" })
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
