import { query } from "@/server/db";
import { route } from "@/server/route";
import { requireGuest } from "@/server/guest";
import { OWNED, SUMMARY_COLS } from "@/server/account";
import { scheduleTick } from "@/server/reminders";

/** The signed-in guest's bookings, soonest check-in first. */
export const GET = route(async (req) => {
  const g = await requireGuest(req);
  scheduleTick();
  return query(
    `SELECT ${SUMMARY_COLS} FROM bookings b JOIN properties p ON p.id = b.property_id WHERE ${OWNED} ORDER BY b.check_in, b.created_at LIMIT 200`,
    [g.id, g.email]);
});
