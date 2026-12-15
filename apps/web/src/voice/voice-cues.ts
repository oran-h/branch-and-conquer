import { TILE, type EntityKind, type GameState, type Point } from "@bac/shared";
import {
  DRONE_BLAST_TILES,
  FOOTPRINT,
  STORM_RADIUS_TILES,
  isBuildingKind,
} from "@bac/content";
import type { FeedLine } from "../game/event-feed";
import type { VoiceLine } from "./announcer";

/**
 * How every simulation check ends its reason when a purchase (unit,
 * building, research, airstrike, mine, repair, trench, tunnel) costs more
 * than the player has. Most give exactly this; the tunnel quote prefixes the
 * price ("Tunnel costs 120 credits. Not enough credits.").
 * `tests/unit/voice-cues.test.ts` checks each of them, so a reworded reason
 * fails a test instead of silently muting "Insufficient funds".
 */
export const CREDIT_SHORTFALL = "Not enough credits.";

/** A refused player action: "Insufficient funds" only for missing credits. */
export function cueForRejection(reason: string): VoiceLine | undefined {
  return reason.endsWith(CREDIT_SHORTFALL) ? "insufficient-funds" : undefined;
}

/**
 * An event-feed line. The feed already detects, from the player's own
 * observation, when one of their buildings finishes construction (#323);
 * repair never touches `construction`, so it never produces this line.
 */
export function cueForFeedLine(
  line: Pick<FeedLine, "kind">,
): VoiceLine | undefined {
  return line.kind === "building-finished"
    ? "construction-complete"
    : undefined;
}

interface Hit extends Point {
  kind: EntityKind;
}

const tileOf = (v: number) => Math.floor(v / TILE);

/**
 * The player's own area weapons that also damage their own buildings, by
 * impact event, with how many tiles around the impact tile they reach.
 */
const OWN_AREA_WEAPONS: Partial<Record<string, number>> = {
  "airstrike-impact": 0,
  "strike-drone-impact": DRONE_BLAST_TILES,
  "storm-impact": STORM_RADIUS_TILES,
};

/**
 * Whether a building of `kind` centred at `at` covers tile (x, y), or comes
 * within `reach` tiles of it.
 */
function covers(
  kind: EntityKind,
  at: Point,
  x: number,
  y: number,
  reach: number,
): boolean {
  if (!isBuildingKind(kind)) return false;
  const half = FOOTPRINT[kind] + reach;
  return (
    Math.abs(tileOf(at.x) - x) <= half && Math.abs(tileOf(at.y) - y) <= half
  );
}

/**
 * Turns one simulation tick into the player's voice cues: "Unit ready" for
 * their own units leaving production and "Our base is under attack!" for an
 * enemy hit on one of their buildings. It sees only what the player may know:
 * the observation of player 0 and the damage observer, which reports only
 * player 0's own pieces.
 */
export class VoiceCues {
  private hits: Hit[] = [];

  /** `DamageObserver.hit` for player 0, called during `step`. */
  hit(victim: Readonly<Hit>): void {
    if (isBuildingKind(victim.kind))
      this.hits.push({ kind: victim.kind, x: victim.x, y: victim.y });
  }

  /**
   * After `step`: the cues of the tick just stepped, at most one per line.
   * `seen` must be `observe(state, 0)`.
   */
  record(seen: Readonly<GameState>): VoiceLine[] {
    const hits = this.hits;
    this.hits = [];
    if (seen.outcome !== "playing") return [];
    const tick = seen.tick - 1;
    const cues: VoiceLine[] = [];
    const events = seen.events.filter((e) => e.tick === tick && e.owner === 0);
    // A player's own airstrike, strike drone and storm damage everything in
    // their area, their own buildings included. That is not an attack on the
    // base. An event's `from` is the centre tile; the reach is in tiles.
    const ownStrikes = events.flatMap((e) => {
      const reach = OWN_AREA_WEAPONS[e.type];
      return reach === undefined
        ? []
        : [{ x: tileOf(e.from.x), y: tileOf(e.from.y), reach }];
    });
    if (
      hits.some(
        (hit) =>
          !ownStrikes.some((s) => covers(hit.kind, hit, s.x, s.y, s.reach)),
      )
    )
      cues.push("base-under-attack");
    if (events.some((e) => e.type === "produced")) cues.push("unit-ready");
    return cues;
  }

  reset(): void {
    this.hits = [];
  }
}
