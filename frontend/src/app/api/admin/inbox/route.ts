import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { queueQuery, withAvailability } from "@/server/admin/queues";

export const GET = route(async (req) => {
  await requireAdmin(req);
  const pending = await queueQuery("WHERE b.status = 'PENDING_APPROVAL' ORDER BY b.created_at DESC LIMIT 100");
  const awaiting = await queueQuery("WHERE b.status = 'AWAITING_PAYMENT' AND b.payment_expires_at > now() ORDER BY b.payment_expires_at LIMIT 100");
  return { pending: await withAvailability(pending), awaitingPayment: await withAvailability(awaiting) };
});
