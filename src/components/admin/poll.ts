"use client";

// Each poll wakes the database, which only sleeps (and stops using the monthly Neon hours) after
// 5 quiet minutes. So an admin tab polls at full speed only while someone is using it.
const IDLE_AFTER_MS = 10 * 60_000;
const IDLE_EVERY_MS = 30 * 60_000;

/** Whether a poll is due: always while in use, every 30 minutes once untouched for 10. */
export function pollDue(now: number, lastUse: number, lastPoll: number): boolean {
  return now - lastUse < IDLE_AFTER_MS || now - lastPoll >= IDLE_EVERY_MS;
}

/** Call `load` every `ms` while the tab is visible and in use, and at once when someone comes back to it. */
export function pollWhileUsed(load: () => void, ms: number): () => void {
  let lastUse = Date.now();
  let lastPoll = Date.now();
  const run = () => {
    lastPoll = Date.now();
    load();
  };
  const tick = () => {
    if (document.visibilityState === "visible" && pollDue(Date.now(), lastUse, lastPoll)) run();
  };
  const used = () => {
    const wasIdle = Date.now() - lastUse >= IDLE_AFTER_MS;
    lastUse = Date.now();
    if (wasIdle && document.visibilityState === "visible") run();
  };
  const shown = () => {
    if (document.visibilityState !== "visible") return;
    lastUse = Date.now();
    run();
  };
  const id = setInterval(tick, ms);
  const events = ["pointerdown", "pointermove", "keydown", "scroll"] as const;
  for (const e of events) window.addEventListener(e, used, { passive: true, capture: true });
  document.addEventListener("visibilitychange", shown);
  return () => {
    clearInterval(id);
    for (const e of events) window.removeEventListener(e, used, { capture: true });
    document.removeEventListener("visibilitychange", shown);
  };
}
