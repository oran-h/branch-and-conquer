import { TICKS_PER_SECOND } from "@bac/shared";

/** Price of one five-second map scan; deliberately expensive and needs playtesting. */
export const SCAN_COST = 600;

/** Five seconds of live whole-map vision, expressed in simulation ticks. */
export const SCAN_TICKS = 5 * TICKS_PER_SECOND;
