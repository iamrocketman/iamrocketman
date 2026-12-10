import "server-only";
import { addDays, nightsBetween } from "../dates";

export const MAX_ADVANCE_DAYS = 540;
export const DEPOSIT_MIN_NIGHTS = 7;
export const DEPOSIT_PERCENT = 20;
/** Statuses that hold dates on the calendar. */
export const HELD_STATUSES = "('AWAITING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED','COMPLETED')";

export type StayRules = { minNights: number; maxNights: number; maxGuests: number };
export type RuleViolation = { field: string; message: string };

export function checkStayRules(r: StayRules, checkIn: string, checkOut: string, guests: number, today: string, allowPast: boolean): RuleViolation | null {
  const v = (field: string, message: string) => ({ field, message });
  if (!allowPast && checkIn < today) return v("checkIn", "Check-in date cannot be in the past");
  if (checkOut <= checkIn) return v("checkOut", "Check-out must be after check-in");
  if (checkIn > addDays(today, MAX_ADVANCE_DAYS)) return v("checkIn", "That date is too far in advance");
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < r.minNights) return v("checkOut", `Minimum stay is ${r.minNights} night${r.minNights === 1 ? "" : "s"}`);
  if (nights > r.maxNights) return v("checkOut", `Maximum stay is ${r.maxNights} nights`);
  if (guests < 1) return v("guests", "At least 1 guest");
  if (guests > r.maxGuests) return v("guests", `This property accommodates up to ${r.maxGuests} guests`);
  return null;
}

export type PriceQuote = { nights: number; nightlyRate: number; subtotal: number; cleaningFee: number; total: number };

export function quote(nightlyPrice: number, cleaningFee: number, checkIn: string, checkOut: string): PriceQuote | null {
  const nights = nightsBetween(checkIn, checkOut);
  if (nights <= 0) return null;
  const subtotal = nightlyPrice * nights;
  const total = subtotal + cleaningFee;
  if (!Number.isSafeInteger(total)) return null;
  return { nights, nightlyRate: nightlyPrice, subtotal, cleaningFee, total };
}

/** (deposit, balance): 20% (rounded up) for 7+ nights, otherwise the full total up front. */
export function splitDeposit(total: number, nights: number): [number, number] {
  if (nights >= DEPOSIT_MIN_NIGHTS) {
    const deposit = Math.floor((total * DEPOSIT_PERCENT + 99) / 100);
    return [deposit, total - deposit];
  }
  return [total, 0];
}
