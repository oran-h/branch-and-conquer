import type { PlayerId, Point, Battlefield } from "./world";
import type { Entity, EntityKind } from "./entities";
import type { GameCommand } from "./commands";

/** How a match is played; a skirmish is the default. */
export type GameMode = "skirmish" | "survival";

/** One-time research a player can buy at its headquarters. */
export type UpgradeKind = "sentinel-weapons";

export interface PlayerState {
  credits: number;
  gathered: number;
  lost: number;
  produced: number;
  /** First tick at which this player may place another building. */
  nextBuildTick: number;
  /**
   * Research bought by this player: the tick at which each upgrade takes
   * effect. A missing key means the upgrade has not been bought.
   */
  upgrades: Partial<Record<UpgradeKind, number>>;
}

export type BattleEvent = {
  tick: number;
  /** Captured on the damage tick. Older snapshots have position-only shots. */
  hit?: {
    shooterKind: EntityKind;
    targetId: number;
    targetKind: EntityKind;
    shield: "none" | "absorbed" | "broken";
  };
  entityId: number;
  from: Point;
  to: Point;
  owner: PlayerId;
} & (
  | {
      type: "delivered";
      /** Older snapshots can contain deliveries without these presentation details. */
      amount?: number;
      receiverKind?: EntityKind;
    }
  | {
      type:
        | "shot"
        | "destroyed"
        | "produced"
        | "crystal-pickup"
        | "airstrike-impact"
        | "mine-disarm-blast"
        | "drone-impact"
        | "drone-splash-hit"
        | "heal"
        | "heal-pulse";
    }
);

export interface CrystalMine {
  /** Absent only in older snapshots. */
  id?: number;
  owner: PlayerId;
  tileX: number;
  tileY: number;
}

export interface AirstrikeFlight {
  owner: PlayerId;
  headquartersId: number;
  tileX: number;
  tileY: number;
  startTick: number;
}

/**
 * An announced or landed supply crate. `holder` is the side that alone has
 * combat units within the capture radius, and `progress` counts its
 * consecutive holding ticks.
 */
export interface SupplyDrop {
  tileX: number;
  tileY: number;
  landTick: number;
  holder: PlayerId | null;
  progress: number;
}

export interface GameState {
  airstrikes: AirstrikeFlight[];
  mines: CrystalMine[];
  /**
   * Each player's explored tiles, row-major like `map.terrain`: 1 once any of
   * the player's entities has seen the tile. Exploration is permanent.
   */
  explored: [number[], number[]];
  supplyDrop: SupplyDrop | null;
  version: 1;
  seed: number;
  randomState: number;
  tick: number;
  nextId: number;
  nextProductionId: number;
  map: Battlefield;
  entities: Entity[];
  players: [PlayerState, PlayerState];
  commands: GameCommand[];
  events: BattleEvent[];
  outcome: "playing" | "blue" | "red" | "draw";
  /**
   * Game mode. Absent means a skirmish, so skirmish states and snapshots made
   * before modes existed are unchanged.
   */
  mode?: "survival";
  /** Survival progress (issue #230); present exactly when `mode` is set. */
  survival?: SurvivalState;
}

/** One survival wave whose budget has been credited to red. */
export interface CreditedWave {
  /** The simulation tick on which the budget was credited. */
  tick: number;
  /** Credits granted: exactly the price of the wave's units. */
  budget: number;
}

/**
 * Wave-controller progress, serialized with the match. Upcoming deadlines are
 * the fixed wave table in content; queued wave production is the red
 * headquarters' queue (with production ids) and red's pending commands.
 */
export interface SurvivalState {
  /** Waves credited so far, in order. */
  credited: CreditedWave[];
  /**
   * Ids of every red wave unit produced so far, in production order, so each
   * unit's wave is known even after other units die.
   */
  units: number[];
}

export interface OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId): GameCommand[];
}
