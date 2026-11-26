/**
 * How far the player is from affording a unit (#604). "Not enough credits."
 * says only that the price is too high; the detail line adds how many credits
 * are missing and, while crystals are coming in, roughly how long the
 * current income takes to cover them.
 */

/** The reason the simulation gives when the price is above the credits. */
export const NOT_ENOUGH_CREDITS = "Not enough credits.";

/**
 * `missing` credits still needed; `perMinute` the income shown in the top bar.
 * Returns "" when nothing is missing.
 */
export function shortfallText(missing: number, perMinute: number): string {
  if (missing <= 0) return "";
  const amount = Math.ceil(missing);
  const credits = `${amount.toLocaleString("en-US")} more ${amount === 1 ? "credit" : "credits"} needed`;
  if (perMinute <= 0) return credits;
  const seconds = Math.ceil((amount * 60) / perMinute);
  const wait =
    seconds < 120 ? `${seconds} s` : `${Math.ceil(seconds / 60)} min`;
  return `${credits} · about ${wait} at the current income`;
}
