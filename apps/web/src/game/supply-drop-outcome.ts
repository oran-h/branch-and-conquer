import {
  TICKS_PER_SECOND,
  type GameState,
  type PlayerId,
  type SupplyDrop,
} from "@bac/shared";
import { HEALING_CRATE, SUPPLY_DROP } from "@bac/content";
import { isExplored, supplyDropKind } from "@bac/simulation";

/**
 * How a crate ended. A capture keeps the crate's tile, since under fog of war
 * its message depends on whether Blue has explored that tile.
 */
export type SupplyDropOutcome =
  | {
      kind: "captured";
      owner: PlayerId;
      tick: number;
      tileX: number;
      tileY: number;
      /** Set for a healing crate (#421), which paid health instead of credits. */
      healing?: true;
    }
  | { kind: "expired"; tick: number };

/** How long the result of a crate stays in the status line. */
export const OUTCOME_TICKS = 5 * TICKS_PER_SECOND;

/**
 * Presentation state: how the last crate ended. The simulation clears the
 * record on capture and on expiry, so the match loop compares the crate
 * before and after every tick. A crate cleared before its lifetime ended was
 * captured, and the cleared record still names the side that held it. It
 * reads the authoritative crate, so a capture Blue could not watch is still
 * recorded; `supplyOutcomeText` decides what Blue may be told about it.
 */
export class SupplyDropOutcomes {
  private outcome: SupplyDropOutcome | null = null;

  /** Call after each tick with the crate as it was before that tick. */
  observe(before: SupplyDrop | null, after: SupplyDrop | null, tick: number) {
    if (!before || after) return;
    const processed = tick - 1;
    if (processed >= before.landTick + SUPPLY_DROP.lifetimeTicks)
      this.outcome = { kind: "expired", tick };
    else if (before.holder !== null)
      this.outcome = {
        kind: "captured",
        owner: before.holder,
        tick,
        tileX: before.tileX,
        tileY: before.tileY,
        ...(supplyDropKind(before) === "healing" && { healing: true as const }),
      };
  }

  /** The result to show at `tick`, while it is recent. */
  active(tick: number): SupplyDropOutcome | null {
    const outcome = this.outcome;
    if (!outcome || tick < outcome.tick || tick - outcome.tick >= OUTCOME_TICKS)
      return null;
    return outcome;
  }

  reset(): void {
    this.outcome = null;
  }
}

/**
 * The status text for an outcome, from Blue's observation (`observe(state,
 * 0)`). Blue's own capture names the reward. Red's capture names Red only if
 * Blue has explored the crate's tile, as the hold itself was shown only then;
 * otherwise Blue learns just that the public crate is gone.
 */
export function supplyOutcomeText(
  outcome: SupplyDropOutcome,
  observed: Readonly<GameState>,
): string {
  if (outcome.kind === "expired") return "Supply crate expired";
  if (outcome.owner === 0 && outcome.healing)
    return `Healing crate captured: +${HEALING_CRATE.amount} health nearby`;
  if (outcome.owner === 0) return `Supply captured: +${SUPPLY_DROP.reward}`;
  return isExplored(observed, 0, outcome.tileX, outcome.tileY)
    ? "Red captured the supply crate"
    : "Supply crate claimed";
}

export const supplyDropOutcomes = new SupplyDropOutcomes();
