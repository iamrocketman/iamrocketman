"use client";

import { useEffect, useRef, useState } from "react";
import { api, ClientApiError, type Schemas } from "@/lib/client";
import type { ISODate } from "@/lib/dates";

/** Dates kept for this visitor until `until` (this device's clock). */
export type DateHold = { id: string; checkIn: ISODate; checkOut: ISODate; until: number };
type Saved = DateHold & { property: string };

const KEY = "lakeview-hold-key";
const SAVED = "lakeview-hold";
let memoryKey = "";

/** This tab's secret: one hold per tab, and only this tab can use or release it. */
export function holdKey(): string {
  let k = memoryKey;
  try {
    k ||= sessionStorage.getItem(KEY) ?? "";
    k ||= Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem(KEY, k);
  } catch {
    // storage blocked: the key lasts until the page is reloaded
  }
  return (memoryKey = k);
}

/** The hold this tab had on the apartment before a reload or a trip to the sign-in page, if time is left. */
export function savedHold(property: string): DateHold | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SAVED) ?? "null") as Saved | null;
    return s && s.property === property && s.until > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export function forgetHold() {
  try {
    sessionStorage.removeItem(SAVED);
  } catch {}
}

/**
 * Keeps the chosen dates for this visitor while they fill in the form, and starts the clock.
 * `expired` turns true when the time is up; `renew` asks for another 5 minutes. When someone else has
 * the dates, `onRefused` gets the message. If the hold fails for any other reason there is no
 * clock, and the request can still be sent (the server checks the dates again).
 */
export function useDateHold(property: string, checkIn: ISODate | null, checkOut: ISODate | null, onRefused: (message: string) => void) {
  const [hold, setHold] = useState<DateHold | null>(null);
  const [expiredAt, setExpiredAt] = useState(0);
  const [round, setRound] = useState(0);
  const refused = useRef(onRefused);
  useEffect(() => {
    refused.current = onRefused;
  });
  // One call at a time, so an older answer can never replace a newer choice.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const asked = useRef(false);

  useEffect(() => {
    if (!checkIn || !checkOut) {
      if (!asked.current) return;
      asked.current = false;
      forgetHold();
      queue.current = queue.current.then(() => api("/api/holds", { method: "DELETE", json: { key: holdKey() } }).catch(() => {}));
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (!live) return;
        asked.current = true;
        try {
          const r = await api<Schemas["HoldDto"]>("/api/holds", { json: { propertyId: property, checkIn, checkOut, key: holdKey() } });
          if (!live) return;
          const h: DateHold = { id: r.id, checkIn, checkOut, until: Date.now() + r.secondsLeft * 1000 };
          setHold(h);
          try {
            sessionStorage.setItem(SAVED, JSON.stringify({ ...h, property } satisfies Saved));
          } catch {}
        } catch (e) {
          if (!live) return;
          setHold(null);
          if (e instanceof ClientApiError && (e.code === "DATES_HELD" || e.code === "DATES_UNAVAILABLE")) refused.current(e.message);
        }
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [property, checkIn, checkOut, round]);

  const current = hold && hold.checkIn === checkIn && hold.checkOut === checkOut ? hold : null;
  const until = current?.until ?? 0;
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => {
      forgetHold();
      setExpiredAt(until);
    }, Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [until]);

  return { hold: current, expired: !!until && expiredAt === until, renew: () => setRound((n) => n + 1) };
}
