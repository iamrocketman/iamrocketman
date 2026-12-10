import { query, queryOne } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { addDays, DEFAULT_TZ, nightsBetween, todayIn } from "@/server/dates";

const LIST = `SELECT b.id, b.reference, b.property_id AS "propertyId", p.name AS "propertyName", b.check_in AS "checkIn", b.check_out AS "checkOut",
    b.nights, b.guests, b.guest_name AS "guestName", b.guest_email AS "guestEmail", b.guest_phone AS "guestPhone", b.total_amount AS "totalAmount",
    b.status, b.payment_status AS "paymentStatus", b.source, b.created_at AS "createdAt"
  FROM bookings b JOIN properties p ON p.id = b.property_id `;

export const GET = route(async (req) => {
  await requireAdmin(req);
  const today = todayIn(DEFAULT_TZ);
  const week = addDays(today, 7);
  const [y, m] = today.split("-").map(Number);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const pr = (await queryOne<{ total: number; active: number }>("SELECT count(*) AS total, count(*) FILTER (WHERE status = 'ACTIVE') AS active FROM properties"))!;
  const bk = (await queryOne<{ total: number; pending: number; upcoming: number }>(
    `SELECT count(*) FILTER (WHERE status NOT IN ('CANCELLED','REJECTED')) AS total, count(*) FILTER (WHERE status = 'PENDING_APPROVAL') AS pending,
            count(*) FILTER (WHERE status = 'CONFIRMED' AND check_out >= $1) AS upcoming FROM bookings`, [today]))!;
  const upcomingCheckIns = await query(LIST + "WHERE b.status = 'CONFIRMED' AND b.check_in >= $1 AND b.check_in < $2 ORDER BY b.check_in LIMIT 20", [today, week]);
  const upcomingCheckOuts = await query(LIST + "WHERE b.status IN ('CONFIRMED','COMPLETED') AND b.check_out >= $1 AND b.check_out < $2 ORDER BY b.check_out LIMIT 20", [today, week]);
  const recentRequests = await query(LIST + "WHERE b.status = 'PENDING_APPROVAL' ORDER BY b.created_at DESC LIMIT 10");
  const { rev } = (await queryOne<{ rev: number }>(
    `SELECT COALESCE(sum(
              nightly_rate * GREATEST(0, (LEAST(check_out, $2::date) - GREATEST(check_in, $1::date)))
              + CASE WHEN check_in >= $1::date AND check_in < $2::date THEN cleaning_fee ELSE 0 END
            ), 0)::bigint AS rev
       FROM bookings WHERE status IN ('CONFIRMED','COMPLETED') AND check_in < $2::date AND check_out > $1::date`, [monthStart, nextMonth]))!;
  // Distinct occupied property-nights this month (direct confirmed and imported events; blocks excluded).
  const { occ } = (await queryOne<{ occ: number }>(
    `SELECT count(DISTINCT (x.property_id, d.day)) AS occ FROM (
         SELECT property_id, check_in AS s, check_out AS e FROM bookings WHERE status IN ('CONFIRMED','COMPLETED') AND check_in < $2::date AND check_out > $1::date
         UNION ALL
         SELECT ev.property_id, ev.start_date, ev.end_date FROM external_calendar_events ev JOIN external_calendars c ON c.id = ev.calendar_id
          WHERE c.is_active AND ev.start_date < $2::date AND ev.end_date > $1::date
       ) x
       JOIN properties p ON p.id = x.property_id AND p.status = 'ACTIVE'
       CROSS JOIN LATERAL generate_series(GREATEST(x.s, $1::date), LEAST(x.e, $2::date) - 1, interval '1 day') AS d(day)`, [monthStart, nextMonth]))!;
  const capacity = pr.active * nightsBetween(monthStart, nextMonth);
  const cal = (await queryOne<{ errors: number; stale: number; last: Date | null }>(
    `SELECT count(*) FILTER (WHERE last_error IS NOT NULL) AS errors, count(*) FILTER (WHERE last_success_at IS NULL OR last_success_at < now() - interval '6 hours') AS stale,
            max(last_success_at) AS last FROM external_calendars WHERE is_active`))!;
  return {
    today, totalProperties: pr.total, activeProperties: pr.active, totalBookings: bk.total, pendingRequests: bk.pending, confirmedUpcoming: bk.upcoming,
    upcomingCheckIns, upcomingCheckOuts, recentRequests, monthlyRevenue: rev, occupancyRate: capacity > 0 ? occ / capacity : 0,
    calendarsWithErrors: cal.errors, staleCalendars: cal.stale, lastCalendarSync: cal.last,
  };
});
