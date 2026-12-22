// The cancellation and date-change policy. One source for the server (which enforces it),
// the booking form (which the guest agrees to) and the account page (which explains it).
// Times are measured to the booking's check-in moment: its date at the apartment's
// check-in time, in Dhaka.

export type Tier = { minHours: number; percent: number; label: string };

/** Refund tiers, earliest first. Under the last tier's hours the booking is locked. */
export const REFUND_TIERS: Tier[] = [
  { minHours: 7 * 24, percent: 100, label: "7 days or more before check-in" },
  { minHours: 3 * 24, percent: 80, label: "3 to 7 days before check-in" },
  { minHours: 24, percent: 60, label: "1 to 3 days before check-in" },
];
/** Inside this many hours before check-in nothing can be cancelled or changed online. */
export const LOCK_HOURS = 24;
/** Dates can be changed online until this many hours before check-in. */
export const CHANGE_MIN_HOURS = 7 * 24;

/** The refund percentage for cancelling `hoursBefore` hours before check-in, or null when locked. */
export function refundPercent(hoursBefore: number): number | null {
  for (const t of REFUND_TIERS) if (hoursBefore >= t.minHours) return t.percent;
  return null;
}

/** Money back, in whole taka (rounded down), for `paid` at `percent`. */
export const refundAmount = (paid: number, percent: number) => Math.max(0, Math.floor((paid * percent) / 100));

export const POLICY_LINES = [
  ...REFUND_TIERS.map((t) => `Cancel ${t.label}: ${t.percent}% of what you paid is refunded.`),
  `Within ${LOCK_HOURS} hours of check-in the booking is locked: it can't be cancelled or changed, and there is no refund.`,
  "You can move your stay to other free dates until 7 days before check-in. If the new dates cost more, you pay the difference online first; if they cost less, we refund the difference.",
  "Refunds are sent by bKash, Nagad or Upay to the number you paid from.",
];

export const POLICY_SUMMARY =
  "I agree to the cancellation policy: 100% refund if I cancel 7+ days before check-in, 80% if 3 to 7 days before, 60% if 1 to 3 days before, and no cancellation or refund within 24 hours of check-in.";

/**
 * QuizFlow's plan prices. It takes money on the same wallets, and the same SMS reaches both sites:
 * payments of exactly these amounts are left to the host here, so one SMS never pays on both.
 * Keep in step with PLANS in QuizFlow's quizflow/billing.py.
 */
export const QUIZFLOW_PRICES = [500, 1000, 1500];
