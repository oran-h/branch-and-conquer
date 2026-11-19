import type { PlayerId, Point, Battlefield } from "./world";
import type { Entity, EntityKind } from "./entities";
import type { GameCommand } from "./commands";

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

export interface GameState {
  airstrikes: AirstrikeFlight[];
  mines: CrystalMine[];
  /**
   * Each player's explored tiles, row-major like `map.terrain`: 1 once any of
   * the player's entities has seen the tile. Exploration is permanent.
   */
  explored: [number[], number[]];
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
}

export interface OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId): GameCommand[];
}
