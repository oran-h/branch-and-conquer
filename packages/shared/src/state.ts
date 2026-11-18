import type { PlayerId, Point, Battlefield } from "./world";
import type { Entity } from "./entities";
import type { GameCommand } from "./commands";

export interface PlayerState {
  credits: number;
  gathered: number;
  lost: number;
  produced: number;
  /** First tick at which this player may place another building. */
  nextBuildTick: number;
}

export interface BattleEvent {
  tick: number;
  type:
    | "shot"
    | "destroyed"
    | "produced"
    | "delivered"
    | "airstrike-impact"
    | "mine-disarm-blast"
    | "heal"
    | "heal-pulse";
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
