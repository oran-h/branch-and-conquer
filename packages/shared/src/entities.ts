import type { PlayerId, Point } from "./world";

export type EntityKind =
  | "headquarters"
  | "soldier"
  | "artillery"
  | "tank"
  | "shielded-sentinel"
  | "harvester"
  | "turret"
  | "sniper-tower"
  | "medic"
  | "robot-dog";

/** Stationary kinds that occupy tiles and block movement. */
export type BuildingKind = "headquarters" | "turret" | "sniper-tower";

/** Mobile kinds produced at the headquarters. */
export type UnitKind = Exclude<EntityKind, BuildingKind>;

/** Buildings players can place on the battlefield. */
export type ConstructibleKind = Exclude<BuildingKind, "headquarters">;

export interface UnitDefinition {
  name: string;
  description: string;
  category: "unit" | "building";
  /** `defense` fires at enemies in range and never moves. */
  behavior: "combat" | "harvest" | "stationary" | "defense" | "disarm";
  health: number;
  cost: number;
  buildTicks: number;
  speed: number;
  radius: number;
  damage: number;
  range: number;
  cooldown: number;
  shield: number;
}

export type Order =
  | { type: "idle" }
  | { type: "move" | "attack-move"; destination: Point }
  | { type: "attack"; targetId: number }
  | { type: "disarm-mine"; mineId: number; completesAt: number | null }
  | { type: "escort"; targetId: number }
  | { type: "return-cargo"; depositId: number | null }
  | { type: "harvest"; depositId: number | null };

export interface Production {
  id: number;
  kind: UnitKind;
  remaining: number;
  total: number;
}

export interface Entity extends Point {
  id: number;
  owner: PlayerId;
  kind: EntityKind;
  health: number;
  maxHealth: number;
  shield: number;
  maxShield: number;
  order: Order;
  path: Point[];
  pathGoal: string;
  blockedTicks: number;
  nextAttack: number;
  facing: number;
  cargo: number;
  harvestProgress: number;
  queue: Production[];
  rally: Point;
  /** Construction ticks left; a building is inactive until this reaches 0. */
  construction: number;
  /**
   * An ongoing repair: `amount` health was paid for and is restored evenly
   * over the repair's fixed duration; `remaining` ticks are left.
   */
  repair: { remaining: number; amount: number } | null;
  /** First tick at which this building may start another repair. */
  nextRepairTick: number;
  /** First tick at which a healer's pulse may heal this unit again. */
  nextHealTick: number;
}
