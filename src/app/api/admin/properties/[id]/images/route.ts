import { queryOne, tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { json, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit } from "@/server/security";
import { MAX_IMAGE_BYTES, sniffImage } from "@/server/images";
import { imageUrl } from "@/server/properties";
import { clean } from "@/server/validate";

// Photos arrive as multipart form data. On Vercel one request carries at most ~4.5 MB, so the
// admin page must send photos one or a few at a time (TODO before switching: shrink them in the browser).
export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const exists = await queryOne("SELECT 1 FROM properties WHERE id = $1", [id]);
  if (!exists) throw ApiError.notFound("Property");
  let form: FormData;
  try {
    form = await req.formData();
  } catch (e) {
    throw ApiError.badRequest(`Upload failed: ${e instanceof Error ? e.message : "invalid form data"}`);
  }
  const alt = [...clean(String(form.get("alt") ?? ""))].slice(0, 200).join("");
  const files: { type: string; data: Buffer }[] = [];
  for (const f of [...form.getAll("files"), ...form.getAll("file")]) {
    if (typeof f === "string") continue;
    const fname = [...(f.name || "photo")].slice(0, 80).join("");
    if (f.size > MAX_IMAGE_BYTES) throw ApiError.badRequest(`"${fname}" is larger than 8 MB`);
    const data = Buffer.from(await f.arrayBuffer());
    const type = sniffImage(data);
    if (!type) throw ApiError.badRequest(`"${fname}" is not a JPEG, PNG or WebP image`);
    files.push({ type, data });
    if (files.length > 20) throw ApiError.badRequest("At most 20 photos per upload");
  }
  if (!files.length) throw ApiError.badRequest("No files received");
  const out = await tx(async (db) => {
    let order = (await db.query("SELECT COALESCE(max(sort_order) + 1, 0) AS o FROM property_images WHERE property_id = $1", [id])).rows[0].o as number;
    const res = [];
    for (const f of files) {
      const imgId = (await db.query("INSERT INTO property_images (property_id, url, alt, sort_order) VALUES ($1, '', $2, $3) RETURNING id", [id, alt, order])).rows[0].id as string;
      const url = imageUrl(imgId);
      await db.query("UPDATE property_images SET url = $2, storage_key = $3 WHERE id = $1", [imgId, url, `db:${imgId}`]);
      await db.query("INSERT INTO image_blobs (image_id, content_type, byte_size, data) VALUES ($1,$2,$3,$4)", [imgId, f.type, f.data.length, f.data]);
      res.push({ id: imgId, url, alt, sortOrder: order });
      order += 1;
    }
    return res;
  });
  await audit(u.id, "property.images_uploaded", "Property", id, { count: out.length }, null);
  return json(out, { status: 201 });
});
