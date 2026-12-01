import { TILE } from "@bac/shared";

/** Credits charged when a Pontoon Bridgelayer starts deploying a floating bridge. */
export const PONTOON_COST = 80;
/** Simulation ticks required to deploy a pontoon bridge once at the bank (5 s). */
export const PONTOON_BUILD_TICKS = 100;
/** Structural hit points of a completed pontoon bridge. */
export const PONTOON_HEALTH = 350;
/** Maximum water tiles an orthogonal pontoon crossing may span. */
export const MAX_PONTOON_SPAN_TILES = 5;
/** Maximum simultaneous active or building pontoon bridges per player. */
export const MAX_ACTIVE_PONTOONS_PER_PLAYER = 2;
/** Working reach from a bank tile to the nearest span tile center. */
export const PONTOON_WORK_RANGE = Math.round(TILE * 1.55);
