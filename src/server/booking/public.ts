import "server-only";
import { addDays, todayIn } from "../dates";
import { unavailableRanges } from "./availability";

export async function availabilityFor(propertyId: string, tz: string, days: number) {
  const today = todayIn(tz);
  return { today, unavailable: await unavailableRanges(propertyId, today, addDays(today, days)) };
}
