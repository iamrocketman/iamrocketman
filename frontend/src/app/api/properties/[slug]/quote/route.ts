import { route } from "@/server/route";
import { activeProperty } from "@/server/properties";
import { ApiError, Errors } from "@/server/errors";
import { date } from "@/server/validate";
import { todayIn } from "@/server/dates";
import { checkStayRules, quote, splitDeposit } from "@/server/booking/rules";
import { unavailableRanges } from "@/server/booking/availability";

/** Authoritative price + availability for a stay (no booking is created). */
export const GET = route<{ slug: string }>(async (req, { slug }) => {
  const q = new URL(req.url).searchParams;
  if (q.get("checkIn") === null || q.get("checkOut") === null) throw ApiError.badRequest("Missing checkIn or checkOut");
  const row = await activeProperty(slug);
  const e = new Errors();
  const a = date(e, "checkIn", q.get("checkIn"));
  const b = date(e, "checkOut", q.get("checkOut"));
  e.finish();
  const guestsRaw = q.get("guests");
  const guests = guestsRaw === null ? 1 : Number(guestsRaw);
  if (!Number.isInteger(guests)) throw ApiError.badRequest("Invalid guests");
  const v = checkStayRules({ minNights: row.min_nights, maxNights: row.max_nights, maxGuests: row.max_guests }, a!, b!, guests, todayIn(row.timezone), false);
  if (v) throw new ApiError(422, "RULE_VIOLATION", v.message).withField(v.field);
  const qt = quote(row.nightly_price, row.cleaning_fee, a!, b!);
  if (!qt) throw ApiError.badRequest("Invalid dates");
  const available = (await unavailableRanges(row.id, a!, b!)).length === 0;
  const [depositAmount, balanceAmount] = splitDeposit(qt.total, qt.nights);
  return { available, quote: qt, depositAmount, balanceAmount };
});
