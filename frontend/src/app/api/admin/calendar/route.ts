import { query } from "@/server/db";
import { ApiError } from "@/server/errors";
import { isUuid, route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { nightsBetween } from "@/server/dates";
import { parseDate } from "@/server/validate";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const sp = new URL(req.url).searchParams;
  const pid = sp.get("propertyId"), from = parseDate(sp.get("from")), to = parseDate(sp.get("to"));
  if (!pid || !isUuid(pid) || !from || !to) throw ApiError.badRequest("Failed to deserialize query string: propertyId, from and to are required");
  if (to <= from || nightsBetween(from, to) > 400) throw ApiError.badRequest("Invalid range (max 400 days)");
  return query(
    `SELECT CASE WHEN status = 'PENDING_APPROVAL' THEN 'pending' ELSE 'direct' END AS kind, id, check_in AS start, check_out AS "end",
            guest_name || ' (' || guests || ')' AS label, reference
       FROM bookings WHERE property_id = $1 AND status IN ('PENDING_APPROVAL','AWAITING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED','COMPLETED')
        AND NOT (status = 'AWAITING_PAYMENT' AND payment_expires_at < now()) AND check_in < $3 AND check_out > $2
     UNION ALL
     SELECT 'external', e.id, e.start_date, e.end_date, c.name || ': ' || COALESCE(NULLIF(e.summary, ''), 'Blocked'), NULL
       FROM external_calendar_events e JOIN external_calendars c ON c.id = e.calendar_id
      WHERE e.property_id = $1 AND c.is_active AND e.start_date < $3 AND e.end_date > $2
     UNION ALL
     SELECT 'block', id, start_date, end_date, COALESCE(NULLIF(reason, ''), 'Blocked'), NULL
       FROM blocked_dates WHERE property_id = $1 AND start_date < $3 AND end_date > $2
     ORDER BY 3`, [pid, from, to]);
});
