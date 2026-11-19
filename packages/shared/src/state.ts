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

export interface BattleEvent {
  tick: number;
  type:
    | "shot"
    | "destroyed"
    | "produced"
    | "delivered"
    | "crystal-pickup"
    | "airstrike-impact"
    | "mine-disarm-blast"
    | "heal"
    | "heal-pulse";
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
}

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
