import "server-only";
import { report } from "./report";
import { query, queryOne, tx } from "./db";
import { newToken } from "./auth";
import { config } from "./env";
import { ApiError } from "./errors";
import { later } from "./route";
import { audit } from "./security";
import { approveChange, changeDto } from "./booking/changes";
import { verifyPayment } from "./booking/flow";
import { bookingConfirmed, dateChanged, paidBySms } from "./notify/templates";
import { QUIZFLOW_PRICES } from "@/lib/policy";

// Automatic payment checking. An Android phone forwards the wallets' "money received" SMS to
// POST /api/sms. A payment a guest reported is verified only when the TrxID, wallet, amount and
// sender number all agree with that SMS; anything else waits for the host, as before.

export type Receipt = { method: string; amount: number; payer: string; trxId: string };

/** The sender names the wallets use. An ordinary phone cannot send from these. */
const SENDERS = new Map([["bkash", "BKASH"], ["nagad", "NAGAD"], ["upay", "UPAY"]]);

const AMOUNT = String.raw`Tk\.? ?(?<amount>\d[\d,]*(?:\.\d+)?)`;
const PAYER = String.raw`(?:\+?88)?(?<payer>01[\d*x]{9})(?![\d*x])`;
// Both start at the first word: the payer writes the "Ref" part, so nothing after it can be trusted.
const RECEIVED = [
  new RegExp(`^You have received (?:payment )?${AMOUNT} from ${PAYER}`, "i"),
  new RegExp(`^Money Received\\.? Amount: ?${AMOUNT}\\.? Sender: ?${PAYER}`, "i"),
];
const TRX_ID = /\b(?:TrxID|TxnID)\b:? ?([A-Z0-9]{6,20})\b/gi;

/** Reads a wallet's "money received" SMS. Null for anything that does not fit exactly. */
export function parseSms(sender: string, text: string): Receipt | null {
  const method = SENDERS.get(sender.trim().toLowerCase());
  const t = text.replace(/\s+/g, " ").trim();
  const m = RECEIVED.map((r) => r.exec(t)).find(Boolean)?.groups;
  const ids = new Set([...t.matchAll(TRX_ID)].map((x) => x[1].toUpperCase()));
  if (!method || !m || ids.size !== 1) return null; // a second ID may have been typed in as the reference
  return { method, amount: Math.floor(Number(m.amount.replaceAll(",", ""))), payer: m.payer, trxId: [...ids][0] };
}

/** Compares phone numbers, allowing for digits the wallet hides, like 01712****78. */
export function sameNumber(shown: string, number: string | null): boolean {
  const n = (number ?? "").replace(/^\+?88(?=01)/, "");
  return shown.length === n.length && [...shown].every((c, i) => c === n[i] || "*xX".includes(c));
}

type Match = { id: string; payer: string; sender: string | null };

/**
 * Verify the payment with this TrxID if the wallet's SMS agrees with every detail. Runs after the
 * SMS is stored and after the guest's details are stored, so either can come first. The SMS must be
 * newer than the approval (or the date-change request): money sent earlier was for something else.
 * An amount that is also a QuizFlow plan price is left to the host (see QUIZFLOW_PRICES).
 */
export async function verifyBySms(trxId: string): Promise<boolean> {
  try {
    const deposit = await queryOne<Match>(
      `SELECT b.id, r.payer, pm.sender_number AS sender
         FROM wallet_receipts r
         JOIN payments pm ON pm.trx_id = r.trx_id AND pm.review = 'SUBMITTED' AND pm.method = r.method AND pm.amount = r.amount
         JOIN bookings b ON b.id = pm.booking_id AND b.status = 'PAYMENT_SUBMITTED' AND b.approved_at <= r.created_at
        WHERE r.trx_id = $1 AND r.amount <> ALL($2::bigint[]) AND NOT EXISTS (SELECT 1 FROM booking_changes c WHERE c.trx_id = r.trx_id)`,
      [trxId, QUIZFLOW_PRICES]);
    if (deposit && sameNumber(deposit.payer, deposit.sender)) {
      const b = await verifyPayment(deposit.id, null, trxId);
      await audit(null, "payment.verified_by_sms", "Booking", b.id, { reference: b.reference, status: b.status, amount: b.deposit_amount, trxId }, null);
      later(async () => {
        await bookingConfirmed(b);
        await paidBySms(b);
      });
      return true;
    }
    const change = await queryOne<Match>(
      `SELECT c.booking_id AS id, r.payer, c.sender_number AS sender
         FROM wallet_receipts r
         JOIN booking_changes c ON c.trx_id = r.trx_id AND c.status = 'PAYMENT_SUBMITTED' AND c.method = r.method
              AND c.difference = r.amount AND c.created_at <= r.created_at
        WHERE r.trx_id = $1 AND r.amount <> ALL($2::bigint[])`, [trxId, QUIZFLOW_PRICES]);
    if (change && sameNumber(change.payer, change.sender)) {
      const r = await approveChange(change.id, null, trxId);
      await audit(null, "booking.date_change_paid_by_sms", "Booking", r.booking.id,
        { reference: r.booking.reference, to: [r.change.new_check_in, r.change.new_check_out], amount: r.change.difference, trxId }, null);
      later(() => dateChanged(r.booking, changeDto(r.change), r.plan));
      return true;
    }
  } catch (e) {
    // Handled by the host a moment ago, or the dates are gone: the host decides. Never fail the caller.
    if (!(e instanceof ApiError)) report("sms-payment", e);
    if (!(e instanceof ApiError)) console.error("automatic payment check failed:", e instanceof Error ? e.message : e);
  }
  return false;
}

/** Store what the phone sent. Null when the SMS is not a payment (its text is not kept). */
export async function receiveSms(sender: string, text: string): Promise<Receipt | null> {
  const r = parseSms(sender, text);
  await query("UPDATE site_settings SET sms_seen_at = now(), sms_seen_payment = $1 WHERE id = 1", [!!r]);
  if (r)
    await query("INSERT INTO wallet_receipts (trx_id, method, amount, payer) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      [r.trxId, r.method, r.amount, r.payer]);
  return r;
}

export async function smsKey(): Promise<string | null> {
  return (await queryOne<{ k: string | null }>("SELECT sms_key AS k FROM site_settings WHERE id = 1"))?.k ?? null;
}

/** What the "Automatic checking" page shows. */
export async function phoneSetup() {
  const r = await queryOne("SELECT sms_key AS key, sms_seen_at AS \"seenAt\", sms_seen_payment AS \"seenPayment\" FROM site_settings WHERE id = 1");
  return { url: `${config.publicApiUrl}/api/sms`, ...r! };
}

/**
 * Make a new key (the old one stops working), or turn automatic checking off. Also drops what the
 * old key sent, so a leaked key cannot verify anything later.
 */
export async function resetPhone(on: boolean) {
  await tx(async (c) => {
    await c.query("UPDATE site_settings SET sms_key = $1, sms_seen_at = NULL, sms_seen_payment = false WHERE id = 1", [on ? newToken() : null]);
    await c.query("DELETE FROM wallet_receipts");
  });
  return phoneSetup();
}
