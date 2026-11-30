import type { GameState, PlayerId } from "@bac/shared";
import { supplyDropContest, supplyDropPhase } from "@bac/simulation";

/**
 * What the interface shows for the current crate. The status line, the
 * battlefield and the minimap all read it, so their states always agree:
 * announced, open (nobody in the ring), contested (both sides) or held by
 * one side with its consecutive holding ticks. Callers pass Blue's
 * observation (`observe(state, 0)`), whose entities and crate hide a hold Blue
 * does not see now.
 */
export type SupplyDropDisplay =
  | { kind: "none" }
  | { kind: "announced"; ticksRemaining: number }
  | { kind: "neutral" | "contested"; ticksRemaining: number }
  | { kind: "held"; holder: PlayerId; progress: number };

export function supplyDropDisplay(
  state: Readonly<GameState>,
): SupplyDropDisplay {
  const phase = supplyDropPhase(state);
  if (phase.phase !== "landed")
    return phase.phase === "none"
      ? { kind: "none" }
      : { kind: "announced", ticksRemaining: phase.ticksRemaining };
  const contest = supplyDropContest(state);
  if (contest === "neutral" || contest === "contested")
    return { kind: contest, ticksRemaining: phase.ticksRemaining };
  if (contest === "none") return { kind: "none" };
  // The record names the side the capture system counted on the last tick;
  // a side that has just arrived has held for no tick yet.
  const drop = state.supplyDrop!;
  return {
    kind: "held",
    holder: contest,
    progress: drop.holder === contest ? drop.progress : 0,
  };
}
