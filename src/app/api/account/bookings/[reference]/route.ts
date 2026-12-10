import { ApiError } from "@/server/errors";
import { route } from "@/server/route";
import { requireGuest } from "@/server/guest";
import { findDetail } from "@/server/account";

/** One of the signed-in guest's bookings, with stay details. */
export const GET = route<{ reference: string }>(async (req, { reference }) => {
  const g = await requireGuest(req);
  if (Buffer.byteLength(reference) > 20) throw ApiError.notFound("Booking");
  return findDetail(g, reference);
});
