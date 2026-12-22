import { route } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { phoneSetup, resetPhone } from "@/server/wallet-sms";

// The phone that forwards wallet SMS. ADMIN only: whoever has the key can fake a payment.

export const GET = route(async (req) => {
  requireAdminRole(await requireAdmin(req));
  return phoneSetup();
});

/** Make a new key; a phone using the old one is cut off. */
export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const r = await resetPhone(true);
  await audit(u.id, "settings.sms_key_created", "SiteSettings", "1", null, null);
  return r;
});

/** Turn automatic checking off. */
export const DELETE = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const r = await resetPhone(false);
  await audit(u.id, "settings.sms_key_removed", "SiteSettings", "1", null, null);
  return r;
});
