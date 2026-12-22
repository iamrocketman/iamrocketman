import { queryOne } from "@/server/db";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { queueQuery, withAvailability } from "@/server/admin/queues";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const items = await queueQuery("WHERE b.status = 'PAYMENT_SUBMITTED' ORDER BY b.updated_at LIMIT 100");
  for (const it of items) {
    it.payment = await queryOne(
      `SELECT pm.id, pm.amount, pm.method, pm.sender_number AS "senderNumber", pm.trx_id AS "trxId", pm.created_at AS "createdAt",
              CASE WHEN r.trx_id IS NOT NULL THEN json_build_object('method', r.method, 'amount', r.amount, 'payer', r.payer, 'receivedAt', r.created_at) END AS sms
         FROM payments pm LEFT JOIN wallet_receipts r ON r.trx_id = pm.trx_id
        WHERE pm.booking_id = $1 AND pm.review = 'SUBMITTED' ORDER BY pm.created_at DESC LIMIT 1`, [it.id]);
  }
  return withAvailability(items);
});
