import { queryOne } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { addDays, DEFAULT_TZ, todayIn } from "@/server/dates";
import { scheduleTick } from "@/server/reminders";

export const GET = route(async (req) => {
  await requireAdmin(req);
  // The admin app polls this, so it doubles as the trigger for reminders and expiries.
  scheduleTick();
  const today = todayIn(DEFAULT_TZ);
  const a = (await queryOne<{ pending: number; pay: number; latest: Date | null }>(
    `SELECT count(*) FILTER (WHERE status = 'PENDING_APPROVAL') AS pending, count(*) FILTER (WHERE status = 'PAYMENT_SUBMITTED') AS pay,
            max(created_at) FILTER (WHERE status = 'PENDING_APPROVAL') AS latest
       FROM bookings WHERE status IN ('PENDING_APPROVAL','PAYMENT_SUBMITTED')`))!;
  const { n } = (await queryOne<{ n: number }>(
    `SELECT count(*) AS n FROM bookings b
      WHERE b.status = 'CONFIRMED' AND b.check_in <= $1 AND b.check_out >= $2
        AND b.total_amount > (SELECT COALESCE(sum(pm.amount), 0) FROM payments pm WHERE pm.booking_id = b.id AND pm.review = 'VERIFIED')`,
    [addDays(today, 7), today]))!;
  const c = (await queryOne<{ alerts: number; latest: Date | null }>(
    `SELECT (SELECT count(*) FROM admin_alerts WHERE resolved_at IS NULL) AS alerts,
            (SELECT max(created_at) FROM payments WHERE review = 'SUBMITTED') AS latest`))!;
  return { pendingApproval: a.pending, paymentsToVerify: a.pay, balancesDue: n, latestRequestAt: a.latest, latestPaymentAt: c.latest, openAlerts: c.alerts };
});
