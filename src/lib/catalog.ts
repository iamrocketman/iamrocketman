import { cache } from "react";
import { apiGet, type PublicProperty } from "./api";

/** Every live apartment, deduplicated per request (layout, page and footer share one call). */
export const getPublicProperties = cache(async (): Promise<PublicProperty[]> => {
  try {
    return await apiGet<PublicProperty[]>("/api/properties");
  } catch {
    return [];
  }
});
