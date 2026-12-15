import type { PlayerId, Point } from "./world";
import type { TunnelTransit } from "./tunnels";
import type { CableCarStation } from "./state";

export type EntityKind =
  | "headquarters"
  | "soldier"
  | "scout"
  | "artillery"
  | "tank"
  | "anti-tank-drone"
  | "shielded-sentinel"
  | "aircraft"
  | "harvester"
  | "heavy-harvester"
  | "turret"
  | "sniper-tower"
  | "wall"
  | "tunnel-entrance"
  | "medic"
  | "bulldozer"
  | "pontoon-bridgelayer"
  | "rpg-soldier"
  | "grenadier"
  | "cryo-trooper"
  | "flame-trooper"
  | "flak-truck"
  | "port"
  | "gunboat"
  | "jet-ski"
  | "warship"
  | "machine-gunner"
  | "iron-dome"
  | "refinery"
  | "storm-beacon"
  | "uav"
  | "troop-transport"
  | "attack-jeep"
  | "attack-dog"
  | "observation-tower"
  | "crystal-extractor"
  | "engineer"
  | "thief"
  | "repair-depot";

/** Stationary kinds that occupy tiles and block movement. */
export type BuildingKind =
  | "headquarters"
  | "turret"
  | "sniper-tower"
  | "wall"
  | "port"
  | "iron-dome"
  | "tunnel-entrance"
  | "refinery"
  | "storm-beacon"
  | "observation-tower"
  | "crystal-extractor"
  | "repair-depot";

/** Mobile kinds produced at a headquarters or a port (see `producer`). */
export type UnitKind = Exclude<EntityKind, BuildingKind>;

/** Buildings players can place on the battlefield. */
export type ConstructibleKind = Exclude<
  BuildingKind,
  "headquarters" | "tunnel-entrance"
>;

/**
 * A production category with its own optional rally point (#544). Units
 * outside both categories always use the headquarters' default rally.
 */
export type RallyCategory = "infantry" | "vehicles";

/** The layer an entity occupies. Ground is the default. */
export type Layer = "ground" | "air";

/** A damage upgrade bought for individual units (see `UNIT_UPGRADES`). */
/** Optional player-selected fire priority for Sniper Towers. */
export type SniperTargetPriority = "nearest" | "light" | "heavy";

export function isSniperTargetPriority(
  value: unknown,
): value is SniperTargetPriority {
  return value === "nearest" || value === "light" || value === "heavy";
}

export type UnitUpgradeKind = "tank-cannon" | "siege-shells";

/**
 * Where a mobile unit can move. Ground units walk on open and bridge tiles;
 * water units sail on water and bridge tiles (under the bridge).
 */
export type Domain = "ground" | "water";

/** Buildings that produce units. */
export type ProducerKind = "headquarters" | "port";

/** How a weapon's shots interact with armor (see `DAMAGE_PERCENT`). */
export type WeaponClass = "rifle" | "cannon" | "explosive";

/** How a piece's armor reduces or amplifies incoming shots. */
export type ArmorClass = "light" | "heavy" | "structure";

export interface MovementCapability {
  speed: number;
}

export interface WeaponCapability {
  class: WeaponClass;
  damage: number;
  range: number;
  cooldown: number;
  burst?: { shots: number; interval: number };
}

/**
 * Area blast carried by a unit's main weapon (#375). Every shot bursts around
 * its impact point according to `reach`, `primary`, `percent`, and optional
 * `maxTargets`.
 */
export interface SplashProfile {
  /** Blast radius around the impact point, in world units. */
  radius: number;
  /** Whether the blast reaches a victim's body/footprint or center-to-center. */
  reach: "body" | "centre";
  /** Whether the blast replaces the direct hit or hits neighbors in addition. */
  primary: "included" | "excluded";
  /** Percentage of a direct shot dealt to blast victims (1–100). */
  percent: number;
  /** Maximum victims hit (nearest first, ties by id); omitted hits every match in state order. */
  maxTargets?: number;
}

export interface UnitDefinition {
  name: string;
  description: string;
  category: "unit" | "building";
  /**
   * `defense` fires at enemies in range and never moves; `beacon` charges a
   * storm its owner can call anywhere on the map.
   */
  behavior:
    | "combat"
    | "scout"
    | "harvest"
    | "stationary"
    | "defense"
    | "beacon"
    | "clear"
    | "bridge"
    | "intercept"
    | "transport"
    | "extract"
    | "capture"
    | "infiltrate";
  health: number;
  cost: number;
  buildTicks: number;
  movement?: MovementCapability;
  radius: number;
  weapon?: WeaponCapability;
  /**
   * How far this entity reveals the battlefield for its owner, in world
   * units. At least its weapon range, so it never needs to shoot at
   * something it has not revealed.
   */
  vision: number;
  shield: number;
  /** Where the entity is: `ground` (the default) or `air`. */
  layer?: Layer;
  /** Where it moves. Ground is the default. */
  domain?: Domain;
  /** The building that produces it. The headquarters is the default. */
  producer?: ProducerKind;
  /** Layers this entity's weapon can hit. Defaults to both. */
  targets?: readonly Layer[];
  /**
   * Flies above the reach of ordinary anti-air (#589): only a weapon whose
   * definition sets `reachesHighAltitude` can target it. Air units only.
   */
  highAltitude?: boolean;
  /** Its weapon can reach a `highAltitude` flyer. Needs `air` in `targets`. */
  reachesHighAltitude?: boolean;
  /**
   * Carries other units (#392): up to `capacity` Sentinels aboard, loaded and
   * unloaded by explicit commands. Ground transports and surface combat
   * carriers may set it; mode eligibility is enforced at the boundary.
   */
  transport?: { capacity: number };
  /**
   * Its hits pin enemy infantry (#423): the target cannot move for `ticks`
   * but keeps firing, and then no pinning weapon can pin it again for
   * `immunityTicks`.
   */
  pin?: { ticks: number; immunityTicks: number };
  /**
   * A building's sight while under construction (#351), when it differs
   * from `vision`: the Observation Tower sees its wide circle only once
   * finished.
   */
  constructionVision?: number;
  /**
   * A stationary extractor (#350): once built it takes `amount` crystals
   * every `intervalTicks` from the crystal field it claimed, which lies
   * within `rangeTiles` of its tile. Only the extract behavior sets it.
   */
  extractor?: { amount: number; intervalTicks: number; rangeTiles: number };
  /**
   * A limited load (#589): `load` shots, then the unit flies home to its
   * headquarters and rearms there for `rearmTicks` before it can fire again.
   */
  munitions?: { load: number; rearmTicks: number };
  /**
   * Airstrike missiles pass it by. An airstrike hits every entity on a tile
   * except the headquarters, so this is set only where that is the intended
   * rule (the Aircraft); a flyer without it, like the Anti-Tank Drone, is hit.
   */
  evadesAirstrikes?: boolean;
  /**
   * Overrides weapon-class eligibility for strike and recon interception.
   * Unspecified uses DRONE_INTERCEPT_WEAPONS (rifles); true opts in (Iron
   * Dome), false opts out (Attack Dog's bite). Surface-layer, combat/defense,
   * weapon readiness and range checks still apply.
   */
  interceptsDrones?: boolean;
  /**
   * A long-range weapon whose range exceeds its sight: it fires only at
   * enemies that one of its owner's units or buildings currently sees.
   */
  needsSpotter?: boolean;
  /** Area blast rule for the unit's main weapon (#375). */
  splash?: SplashProfile;
  /**
   * A secondary gun for flyers: against a target in the air a shot deals
   * this percent of its damage and never splashes (the splash belongs to the
   * main weapon, which is for the ground). Needs `air` in `targets`.
   */
  airDamagePercent?: number;
  /**
   * Fights an enemy flyer that can shoot it, within its sight, before
   * anything else its order asks, except a plain move. The order is kept, so
   * it resumes once the threat is gone.
   */
  prioritizesAirThreats?: boolean;
  firesWhileMoving?: boolean;
  /**
   * When this unit is destroyed it falls for `ticks` and then deals `damage`
   * to every ground entity, of either side, within `tileRadius` tiles.
   */
  crash?: { ticks: number; damage: number; tileRadius: number };
  /**
   * Crystals a harvesting unit carries per trip. Only units with the harvest
   * behavior may set it; others carry nothing. Defaults to HARVEST_CAPACITY.
   */
  cargoCapacity?: number;
  /**
   * A weapon that fires only while set up: the unit must have stood still for
   * this many ticks since it last moved (`Entity.movedAt`). Absent means it
   * fires on the move like any other weapon.
   */
  setupTicks?: number;
  /** Armor class that scales incoming shots. */
  armor: ArmorClass;
  /**
   * Directional armor (#633): percentages of a direct shot's damage taken
   * from the front, the sides and the rear of the unit's chassis, applied
   * with the weapon-versus-armor percentage and rounded once.
   */
  directionalArmor?: { front: number; side: number; rear: number };
}

export interface QueuedOrder {
  type: "move" | "attack-move";
  destination: Point;
}

export type Order =
  | { type: "idle" }
  | { type: "hold-position" }
  | { type: "enter-garrison"; garrisonId: number }
  | { type: "attack-garrison"; garrisonId: number }
  | { type: "capture"; buildingId: number }
  // A Thief (#830) walking to an enemy Refinery to steal credits.
  | { type: "infiltrate"; refineryId: number }
  | { type: "enter-tunnel"; entranceId: number }
  | { type: "board-transport"; transportId: number }
  | { type: "enter-repair-depot"; depotId: number }
  | { type: "move" | "attack-move"; destination: Point }
  | { type: "patrol"; origin: Point; destination: Point; returning: boolean }
  | { type: "attack"; targetId: number }
  | { type: "escort"; targetId: number }
  | {
      type: "board-cable-car";
      station: CableCarStation;
      destination: Point;
    }
  | {
      type: "harvest" | "return-cargo";
      depositId: number | null;
      delivery?: { buildingId: number; destination: Point };
    }
  | { type: "clear"; tileX: number; tileY: number }
  | { type: "build-pontoon"; tileX: number; tileY: number };

export interface Production {
  id: number;
  kind: UnitKind;
  remaining: number;
  total: number;
  /**
   * Credits charged when the order was accepted; a cancel refunds the unbuilt
   * share. Harvest units can cost more than their definition (#278).
   */
  price: number;
  /** Duration is fixed on first production tick. Absent in older snapshots. */
  started?: boolean;
}

/**
 * A UAV's flight state (#589). It circles `loiter` (or holds where it is
 * while that is null), fires only at ordered targets while it has
 * `munitions`, and flies home to rearm when they run out or it is sent.
 */
export interface UavState {
  munitions: number;
  /** The point it circles; set when a move order arrives. */
  loiter: Point | null;
  /** Which point of its circle it is flying to. */
  loiterStep: number;
  /** Flying home to its headquarters to rearm. */
  returning: boolean;
  /** While it waits at its headquarters, the tick its rearm completes. */
  rearmUntil: number | null;
}

export interface PassageMove {
  group: string;
  rank: number;
  entry: Point;
  exit: Point;
  rally: Point;
  goal: Point;
  phase: "entry" | "exit" | "rally" | "ready" | "advance";
  bestDistance: number | null;
  progressTick: number;
}

export interface Entity extends Point {
  /** Missing means nearest (compatible with old match snapshots). */
  sniperTargetPriority?: SniperTargetPriority;
  /** The one-time Fortification health increase has been applied. */
  fortificationApplied?: true;
  /** Private one-shot squad trigger. Absent means ordinary combat. */
  ambush?: { id: number; center: Point };
  /** Absent on the surface; serializable underground position and destination. */
  tunnel?: TunnelTransit;
  /**
   * Under its owner's active Iron Curtain (#810): it takes no damage until
   * that curtain ends, or until it leaves the field.
   */
  ironCurtain?: true;
  id: number;
  owner: PlayerId;
  kind: EntityKind;
  health: number;
  maxHealth: number;
  shield: number;
  maxShield: number;
  order: Order;
  waypoints?: QueuedOrder[];
  /** An automatic Scout move or a paused search for another destination. */
  scoutNavigation?: {
    progress?: { remaining: number; tick: number };
    retryAt?: number;
    skipped?: { tile: number; until: number };
  };
  passageMove?: PassageMove;
  movement?: { path: Point[]; pathGoal: string; blockedTicks: number };
  weapon?: { nextAttack: number; burstShotsFired?: number };
  /**
   * Re-plans around units within the crowd settling distance of the current
   * move or attack-move order's destination that brought the unit no closer
   * (#228), and the closest distance it had reached when the count started.
   * Omitted until the first such re-plan, including in older snapshots.
   */
  crowdStall?: { replans: number; closest: number };
  /**
   * The tick the unit last moved, kept only for kinds with `setupTicks`: its
   * weapon fires once `setupTicks` have passed since then.
   */
  movedAt?: number;
  facing: number;
  /**
   * The chassis heading of a unit with directional armor (#633), separate
   * from `facing`, which also turns to aim: only its own movement sets it,
   * the direction of its last step. Absent for other kinds.
   */
  hullFacing?: number;
  cargo: number;
  /**
   * Credit value of currently carried crystals (#300), accumulated at harvest
   * time so switching fields mid-load never reprices earlier crystals.
   * Omitted in legacy snapshots, which default to `cargo` (1 credit/crystal).
   */
  cargoValue?: number;
  harvestProgress: number;
  queue: Production[];
  /** HQ only. Absent when repeat production is off. */
  repeat?: UnitKind;
  rally: Point;
  /**
   * Per-category rally points (#544) that override `rally` for the units of
   * that category. Present only on a headquarters with at least one set.
   */
  rallyOverrides?: Partial<Record<RallyCategory, Point>>;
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
  /**
   * Storm Beacons only: ticks left until the next storm can be called. It
   * starts counting once construction completes and is 0 when ready.
   */
  charge?: number;
  /**
   * Camouflage (#321): the unit is hidden from the enemy while the tick is
   * before this one. 0 when it has never been camouflaged or was revealed.
   */
  /** Present only on a UAV (#589). */
  uav?: UavState;
  /**
   * The Sentinels aboard a carrier, in boarding order. They
   * are not in `state.entities` while aboard: they keep their stable id,
   * owner and health, and cannot be ordered or targeted until unloaded.
   * Present only on a transport, once it has carried someone.
   */
  passengers?: Entity[];
  /**
   * The vehicle inside a Repair Depot (#747), at most one. Like a passenger
   * it is not in `state.entities` while inside: it keeps its stable id,
   * owner and health, cannot be ordered, seen by the enemy or targeted, and
   * drives out once repaired. Present only on a Repair Depot while occupied.
   */
  repairBay?: Entity;
  /**
   * Pinned by an Attack Dog's bite (#423): the unit does not move before
   * this tick, though it keeps its orders and keeps firing.
   */
  pinnedUntil?: number;
  frozenUntil?: number;
  freezeImmuneUntil?: number;
  burn?: { until: number; nextDamage: number };
  /** No pinning weapon can pin this unit again before this tick (#423). */
  pinImmuneUntil?: number;
  /**
   * The crystal field a Crystal Extractor claimed when it was placed (#350).
   * No other extractor may claim it while this one stands.
   */
  extractsDepositId?: number;
  camouflagedUntil: number;
  /** Ticks this Sentinel has stood idle beside a forest, gathering camouflage. */
  camouflageProgress: number;
  /**
   * The enemy whose weapon shot last damaged this entity, and the tick of
   * that shot (`null` and -1 before the first hit). Idle and attack-moving
   * combat units use it to answer attackers beyond their own weapon range.
   */
  lastAttackerId: number | null;
  lastAttackedTick: number;
  /**
   * Original idle position before chasing an attacker (#843). The optional
   * elapsed return ticks count only while attempting to walk back.
   * Cleared on arrival, abandonment, or a new order.
   */
  retaliationPost?: Point & { returnTicks?: number };
  /** Ticks accumulated toward clearing the current obstacle tile. */
  clearProgress: number;
  /**
   * First tick at which a Combat Stim boost (#349) no longer applies. Absent
   * on a unit that was never boosted, so older snapshots load unchanged.
   */
  stimUntil?: number;
  /**
   * The tick at which this unit's bought damage upgrade takes effect; absent
   * until one is bought. Before that tick the unit is still upgrading.
   */
  upgradeReadyTick?: number;
  /**
   * Original idle position recorded when an idle combat unit steps forward
   * to engage a nearby enemy within its guard radius (#509). Cleared once it
   * returns to post or receives any new order. Absent in older snapshots.
   */
  guardPost?: Point;
}
