import { queryOne } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, route } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { adminSettings, SETTINGS_RETURNING } from "@/server/admin/settings";
import * as v from "@/server/validate";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return adminSettings();
});

function httpsOrEmpty(e: Errors, field: string, raw: string): string {
  const s = v.clean(raw);
  let ok = true;
  try {
    new URL(s);
  } catch {
    ok = false;
  }
  if (s && (!s.startsWith("https://") || !ok || s.length > 300)) e.add(field, "Enter a full https:// link");
  return s;
}

const REQUIRED = ["businessName", "phone", "whatsapp", "email", "address", "facebookUrl", "instagramUrl", "notificationEmail"];
const OPTIONAL = ["bkashNumber", "nagadNumber", "upayNumber", "paymentInstructions"];

export const PUT = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const b = (await body<Record<string, unknown>>(req)) ?? {};
  const f: Record<string, string> = {};
  for (const k of REQUIRED) {
    if (typeof b[k] !== "string") throw ApiError.badRequest(`Invalid request body: missing field \`${k}\``);
    f[k] = b[k] as string;
  }
  for (const k of OPTIONAL) {
    if (b[k] !== undefined && typeof b[k] !== "string") throw ApiError.badRequest(`Invalid request body: invalid field \`${k}\``);
    f[k] = (b[k] as string | undefined) ?? "";
  }
  const e = new Errors();
  const businessName = v.text(e, "businessName", f.businessName, 1, 100);
  const phone = v.text(e, "phone", f.phone, 0, 40);
  const whatsapp = f.whatsapp.replace(/[^0-9]/g, "");
  if (whatsapp.length > 20) e.add("whatsapp", "Too long");
  const email = f.email.trim() ? v.email(e, "email", f.email) : "";
  const notificationEmail = f.notificationEmail.trim() ? v.email(e, "notificationEmail", f.notificationEmail) : "";
  const address = v.text(e, "address", f.address, 0, 300);
  const facebookUrl = httpsOrEmpty(e, "facebookUrl", f.facebookUrl);
  const instagramUrl = httpsOrEmpty(e, "instagramUrl", f.instagramUrl);
  const bkash = f.bkashNumber.trim() ? v.phone(e, "bkashNumber", f.bkashNumber) : "";
  const nagad = f.nagadNumber.trim() ? v.phone(e, "nagadNumber", f.nagadNumber) : "";
  const upay = f.upayNumber.trim() ? v.phone(e, "upayNumber", f.upayNumber) : "";
  const instructions = v.text(e, "paymentInstructions", f.paymentInstructions, 0, 500);
  e.finish();
  const r = await queryOne(
    `UPDATE site_settings SET business_name=$1, phone=$2, whatsapp=$3, email=$4, address=$5, facebook_url=$6, instagram_url=$7, notification_email=$8,
            bkash_number=$9, nagad_number=$10, upay_number=$12, payment_instructions=$11 WHERE id = 1 RETURNING ${SETTINGS_RETURNING}`,
    [businessName, phone, whatsapp, email, address, facebookUrl, instagramUrl, notificationEmail, bkash, nagad, instructions, upay]);
  await audit(u.id, "settings.updated", "SiteSettings", "1", null, null);
  return r;
});
