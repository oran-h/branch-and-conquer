import type { PlayerState } from "@bac/shared";
import {
  PRODUCTION_GAP_MIN,
  PRODUCTION_GAP_RATIO,
} from "../../../apps/web/src/ui/match-tip";

/**
 * The same formatting as the tip and the summary table (the runtime's
 * locale), so expected texts hold on a machine with any locale.
 */
export const fmt = (value: number) => value.toLocaleString();

/** Rule 2's condition, restated here to guard the outcome fixtures. */
export const outProduced = (you: PlayerState, red: PlayerState) =>
  red.produced >= PRODUCTION_GAP_RATIO * you.produced &&
  red.produced - you.produced >= PRODUCTION_GAP_MIN;
