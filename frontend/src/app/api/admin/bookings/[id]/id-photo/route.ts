import { queryOne } from "@/server/db";
import { ApiError } from "@/server/errors";
import { route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { audit, clientIp } from "@/server/security";

export const GET = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const row = await queryOne<{ id_photo: Buffer; id_photo_type: string }>(
    "SELECT id_photo, id_photo_type FROM booking_guest_details WHERE booking_id = $1 AND id_photo IS NOT NULL", [id]);
  if (!row) throw ApiError.notFound("ID photo");
  await audit(u.id, "booking.id_photo_viewed", "Booking", id, null, clientIp(req.headers));
  return new Response(new Uint8Array(row.id_photo), {
    headers: { "content-type": row.id_photo_type, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": 'inline; filename="guest-id"' },
  });
});
