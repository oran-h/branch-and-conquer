import type { PlayerId, Point } from "./world";

export type EntityKind =
  | "headquarters"
  | "soldier"
  | "artillery"
  | "tank"
  | "anti-tank-drone"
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

/** The layer an entity occupies. Ground is the default. */
export type Layer = "ground" | "air";

/** How a weapon's shots interact with armor (see `DAMAGE_PERCENT`). */
export type WeaponClass = "rifle" | "cannon";

/** How a piece's armor reduces or amplifies incoming shots. */
export type ArmorClass = "light" | "heavy" | "structure";

export interface UnitDefinition {
  name: string;
  description: string;
  category: "unit" | "building";
  layer?: Layer;
  /** `defense` fires at enemies in range and never moves. */
  behavior:
    "combat" | "harvest" | "stationary" | "defense" | "intercept" | "disarm";
  health: number;
  cost: number;
  buildTicks: number;
  speed: number;
  radius: number;
  damage: number;
  range: number;
  cooldown: number;
  /**
   * How far this entity reveals the battlefield for its owner, in world
   * units. At least its weapon range, so it never needs to shoot at
   * something it has not revealed.
   */
  vision: number;
  shield: number;
  /**
   * A long-range weapon whose range exceeds its sight: it fires only at
   * enemies that one of its owner's units or buildings currently sees.
   */
  needsSpotter?: boolean;
  /** Armor class that scales incoming shots. */
  armor: ArmorClass;
  /** Weapon class of each shot. Pieces without a conventional shot use null. */
  weapon: WeaponClass | null;
}

export interface QueuedOrder {
  type: "move" | "attack-move";
  destination: Point;
}

export type Order =
  | { type: "idle" }
  | { type: "move" | "attack-move"; destination: Point }
  | { type: "patrol"; origin: Point; destination: Point; returning: boolean }
  | { type: "attack"; targetId: number }
  | {
      type: "disarm-mine";
      mineId: number;
      mineTile: { tileX: number; tileY: number };
      completesAt: number | null;
    }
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
  waypoints?: QueuedOrder[];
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
