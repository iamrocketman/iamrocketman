/** Today in Dhaka, YYYY-MM-DD. */
export const dhakaToday = () => new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);
