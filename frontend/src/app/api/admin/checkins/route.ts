import { query } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { addDays, DEFAULT_TZ, todayIn } from "@/server/dates";
import { QUEUE_SELECT, queueDefaults, type QueueItem } from "@/server/admin/queues";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const today = todayIn(DEFAULT_TZ);
  const items = await query<QueueItem>(
    `SELECT * FROM (${QUEUE_SELECT} WHERE b.status = 'CONFIRMED' AND b.check_in <= $1 AND b.check_out >= $2) q
      WHERE q."totalAmount" > q."amountPaid" ORDER BY q."checkIn" LIMIT 100`, [addDays(today, 7), today]);
  return items.map((i) => queueDefaults({ ...i, availability: "free" }));
});
