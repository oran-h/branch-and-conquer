import { TILE } from "@bac/shared";

/**
 * Scatter (#756): one click spreads the selected infantry apart, away from
 * the group's center, as counterplay to splash damage and Tank crushing.
 * Values are starting points to be tuned in play.
 */

/** Farthest a scattering unit may be sent from where it stands. */
export const SCATTER_DISTANCE = 2 * TILE;
