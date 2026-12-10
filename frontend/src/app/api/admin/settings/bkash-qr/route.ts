import { query } from "@/server/db";
import { ApiError, Errors } from "@/server/errors";
import { body, route } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { sniffImage } from "@/server/images";
import { adminSettings } from "@/server/admin/settings";

const MAX = 2 * 1024 * 1024;

function decodeQr(raw: string): { bytes: Buffer; type: string } | string {
  const i = raw.indexOf(";base64,");
  const b64 = (raw.startsWith("data:") && i >= 0 ? raw.slice(i + 8) : raw).trim();
  if (b64.length > Math.floor(MAX / 3) * 4 + 8) return "The image is larger than 2 MB";
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) return "The image could not be read. Please choose it again.";
  const bytes = Buffer.from(b64, "base64");
  if (bytes.length > MAX) return "The image is larger than 2 MB";
  const type = sniffImage(bytes);
  if (!type) return "Use a JPEG, PNG or WebP image";
  return { bytes, type };
}

export const PUT = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const b = (await body<{ image?: unknown }>(req, 3 * 1024 * 1024)) ?? {};
  if (b.image !== undefined && b.image !== null && typeof b.image !== "string") throw ApiError.badRequest("Invalid request body: invalid field `image`");
  const raw = typeof b.image === "string" ? b.image.trim() : "";
  let bytes: Buffer | null = null, type: string | null = null;
  if (raw) {
    const d = decodeQr(raw);
    if (typeof d === "string") {
      const e = new Errors();
      e.add("image", d);
      e.finish();
    } else ({ bytes, type } = d as { bytes: Buffer; type: string });
  }
  await query("UPDATE site_settings SET bkash_qr = $1, bkash_qr_type = $2, bkash_qr_updated_at = now() WHERE id = 1", [bytes, type]);
  await audit(u.id, type ? "settings.bkash_qr_uploaded" : "settings.bkash_qr_removed", "SiteSettings", "1", null, null);
  return adminSettings();
});
