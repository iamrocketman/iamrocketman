import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route } from "@/server/route";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = route<{ id: string }>(async (_req, { id }) => {
  if (!UUID.test(id)) throw ApiError.badRequest("Invalid image id");
  const row = await queryOne<{ content_type: string; data: Buffer }>("SELECT content_type, data FROM image_blobs WHERE image_id = $1", [id]);
  if (!row) throw ApiError.notFound("Image");
  return new Response(new Uint8Array(row.data), {
    headers: { "content-type": row.content_type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
});
