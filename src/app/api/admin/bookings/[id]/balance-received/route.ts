import { ApiError } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import * as flow from "@/server/booking/flow";
import { bookingDto } from "@/server/booking/model";
import { logAction } from "@/server/admin/queues";

const METHODS = ["CASH", "BANK_TRANSFER", "BKASH", "NAGAD", "UPAY", "CARD", "OTHER"];

export const POST = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  const id = uuid(p.id);
  const b = ((await body(req)) ?? {}) as { method?: unknown };
  const method = typeof b.method === "string" ? b.method : "CASH";
  if (!METHODS.includes(method)) throw ApiError.badRequest("Invalid method");
  const [bk, amount] = await flow.recordBalance(id, u.id, method);
  await logAction(u, "payment.balance_received", bk, { amount, method });
  return bookingDto(bk);
});
