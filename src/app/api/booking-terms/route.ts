import { route } from "@/server/route";
import { KEEP_ID_DAYS_AFTER_STAY, KEEP_ID_DAYS_IF_CANCELLED, TERMS_TEXT } from "@/server/booking/details";

/** The agreement shown on the booking form, and how long ID photos are kept. */
export const GET = route(async () => ({ text: TERMS_TEXT, keepIdDaysAfterStay: KEEP_ID_DAYS_AFTER_STAY, keepIdDaysIfCancelled: KEEP_ID_DAYS_IF_CANCELLED }));
