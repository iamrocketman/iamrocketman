import { cache } from "react";
import { apiGet, type PublicSettings } from "./api";

export type { PublicSettings };

/** The business Instagram profile; used when no link is set in Admin → Settings. */
export const INSTAGRAM_URL = "https://www.instagram.com/lakeviewstay.space/";

const FALLBACK: PublicSettings = { businessName: "Lakeview Stay", phone: "", whatsapp: "", email: "", address: "Uttara, Dhaka, Bangladesh", facebookUrl: "", instagramUrl: INSTAGRAM_URL };

/** Contact details configured in Admin → Settings (deduplicated per request). */
export const getSettings = cache(async (): Promise<PublicSettings> => {
  try {
    const s = await apiGet<PublicSettings>("/api/settings");
    return { ...s, instagramUrl: s.instagramUrl.trim() || INSTAGRAM_URL };
  } catch {
    return FALLBACK;
  }
});

export { whatsappLink } from "./whatsapp";
