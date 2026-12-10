import { queryOne } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { queueQuery, withAvailability } from "@/server/admin/queues";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const items = await queueQuery("WHERE b.status = 'PAYMENT_SUBMITTED' ORDER BY b.updated_at LIMIT 100");
  for (const it of items) {
    it.payment = await queryOne(
      `SELECT id, amount, method, sender_number AS "senderNumber", trx_id AS "trxId", created_at AS "createdAt" FROM payments
        WHERE booking_id = $1 AND review = 'SUBMITTED' ORDER BY created_at DESC LIMIT 1`, [it.id]);
  }
  return withAvailability(items);
});
