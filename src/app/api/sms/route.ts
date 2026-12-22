import { timingSafeEqual } from "node:crypto";
import { ApiError } from "@/server/errors";
import { tokenHash } from "@/server/auth";
import { body, optStr, route } from "@/server/route";
import { receiveSms, smsKey, verifyBySms } from "@/server/wallet-sms";

/**
 * Called by the SMS forwarding app on the host's Android phone. The key travels in the body, which
 * is never logged. Other messages still get a 200, or the phone would keep sending them.
 */
export const POST = route(async (req) => {
  const b = await body(req, 16 * 1024);
  const key = await smsKey();
  // Hashed first, so both sides always have the same length.
  if (!key || !timingSafeEqual(Buffer.from(tokenHash(optStr(b, "key") ?? "")), Buffer.from(tokenHash(key))))
    throw ApiError.forbidden("This key is not valid. Copy the settings from Admin > Payments > Automatic checking again.");
  const r = await receiveSms(optStr(b, "from") ?? "", optStr(b, "text") ?? "");
  return { payment: !!r, verified: r ? await verifyBySms(r.trxId) : false };
});
