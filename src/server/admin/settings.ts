import "server-only";
import { queryOne } from "../db";

const QR_SQL = `CASE WHEN bkash_qr IS NOT NULL THEN 'data:' || bkash_qr_type || ';base64,' || translate(encode(bkash_qr, 'base64'), E'\\n', '') END AS "bkashQr"`;
export const SETTINGS_RETURNING = `business_name AS "businessName", phone, whatsapp, email, address, facebook_url AS "facebookUrl", instagram_url AS "instagramUrl",
  notification_email AS "notificationEmail", bkash_number AS "bkashNumber", nagad_number AS "nagadNumber", upay_number AS "upayNumber", payment_instructions AS "paymentInstructions", ${QR_SQL}`;

export async function adminSettings() {
  return (await queryOne(`SELECT ${SETTINGS_RETURNING} FROM site_settings WHERE id = 1`))!;
}
