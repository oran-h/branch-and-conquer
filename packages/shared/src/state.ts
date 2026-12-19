import type { OpeningKind } from "./openings";
import type { PlayerId, Point, Battlefield } from "./world";
import type { Entity, EntityKind, UnitKind } from "./entities";
import type { GameCommand } from "./commands";
import type { TunnelConnection } from "./tunnels";
import type { PontoonBridge } from "./pontoons";

/** How a match is played; a skirmish is the default. */
export type GameMode =
  "skirmish" | "survival" | "naval" | "laboratory" | "sandbox";

/** One-time research a player can buy at its headquarters. */
export type UpgradeKind =
  "sentinel-weapons" | "production-efficiency" | "fortification";

export interface PlayerState {
  /** Private owner-local group sequence, initialized on the first ambush. */
  nextAmbushId?: number;
  credits: number;
  gathered: number;
  lost: number;
  produced: number;
  /** First tick at which this player may place another building. */
  nextBuildTick: number;
  /** Camouflage gathered and not yet spent (#321), at most the stock limit. */
  camouflage: number;
  /** Strike drones ready to launch (#159). */
  drones: number;
  /** Tick at which the next drone is earned while below the maximum. */
  nextDroneTick: number;
  /**
   * Research bought by this player: the tick at which each upgrade takes
   * effect. A missing key means the upgrade has not been bought.
   */
  upgrades: Partial<Record<UpgradeKind, number>>;
  /**
   * The map scan lasts while `state.tick < scanUntil`. Optional so snapshots
   * made before scans existed restore as if no scan was ever bought.
   */
  scanUntil?: number;
}

export type BattleEvent = {
  /** Present for underground events; never drawn as surface gunfire. */
  tunnelId?: number;
  tick: number;
  /** Captured on the damage tick. Older snapshots have position-only shots. */
  hit?: {
    shooterKind: EntityKind;
    targetId: number;
    targetKind: EntityKind;
    shield: "none" | "absorbed" | "broken";
  };
  entityId: number;
  /**
   * For a heal: the unit healed (#321), so a heal on a camouflaged unit stays
   * hidden from the enemy wherever that unit has moved since. The other
   * side sees it only while it can observe that unit. Older snapshots' heals
   * have none.
   */
  healedId?: number;
  from: Point;
  to: Point;
  owner: PlayerId;
  /** Optional objective metadata for strategic objective events. */
  objectiveId?: string;
  label?: string;
} & (
  | {
      type: "delivered";
      /** Older snapshots can contain deliveries without these presentation details. */
      amount?: number;
      receiverKind?: EntityKind;
    }
  | {
      /**
       * A Thief (#830) took `amount` credits from the Refinery at `to`.
       * `owner` is the Thief's side; the victim is the other player.
       */
      type: "credits-stolen";
      amount: number;
    }
  | {
      type:
        | "ambush-triggered"
        | "shot"
        | "freeze-launch"
        | "destroyed"
        | "crushed"
        | "produced"
        | "crystal-pickup"
        | "airstrike-impact"
        | "drone-launch"
        | "recon-launch"
        | "recon-down"
        | "strike-drone-impact"
        | "drone-down"
        | "intercept"
        | "drone-impact"
        | "drone-splash-hit"
        | "splash-hit"
        | "wreck-impact"
        | "heal"
        | "heal-pulse"
        | "storm-impact"
        | "airstrike-intercepted"
        | "base-blast"
        | "clear-unreachable"
        | "obstacle-cleared"
        | "pontoon-built"
        | "pontoon-destroyed"
        | "pontoon-blocked"
        | "combat-stim"
        | "objective-captured"
        | "objective-lost"
        | "objective-contested";
    }
);

export interface CrystalMine {
  owner: PlayerId;
  tileX: number;
  tileY: number;
}

export interface Trench {
  owner: PlayerId;
  tileX: number;
  tileY: number;
}

export interface AirstrikeFlight {
  targets?: { tileX: number; tileY: number }[];
  owner: PlayerId;
  headquartersId: number;
  tileX: number;
  tileY: number;
  startTick: number;
  /**
   * The age (ticks since the plane entered) at which an Iron Dome shot the
   * plane down. Absent while the plane flies, and in snapshots made before the
   * Iron Dome. The plane releases nothing from that age on; missiles it had
   * already released still land.
   */
  downedAge?: number;
}

export type CableCarStation = 0 | 1;

export interface CableCarState {
  station: CableCarStation;
  boardingSince?: number;
  journey?: {
    destination: CableCarStation;
    startedAt: number;
    arrivesAt: number;
    passengers: Entity[];
  };
}

/** A strike drone in flight from its headquarters to a target tile. */
export interface DroneFlight {
  /** Unique within the match, taken from the entity id sequence. */
  id: number;
  owner: PlayerId;
  headquartersId: number;
  /** Current position, in world units. */
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  health: number;
  launchTick: number;
}

export const DIFFICULTIES = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DEFAULT_DIFFICULTY: Difficulty = "normal";

export function isDifficulty(value: unknown): value is Difficulty {
  return (
    typeof value === "string" &&
    (DIFFICULTIES as readonly string[]).includes(value)
  );
}

/**
 * A destroyed unit with a `crash` rule, falling where it was shot down. It
 * lands at `landTick` and then damages the ground beneath it.
 */
export interface FallingWreck {
  /** The destroyed unit's id: unique, so a wreck can land only once. */
  id: number;
  owner: PlayerId;
  kind: EntityKind;
  x: number;
  y: number;
  facing: number;
  startTick: number;
  landTick: number;
}

/**
 * A player's once-per-match Base Blast. It stays in the state after it
 * detonates, so a player who used it can't start another.
 */
export interface BaseBlast {
  owner: PlayerId;
  headquartersId: number;
  /** Tick of the command that started the charge. */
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

/**
 * An enemy building as a player last saw it (#358): where it stood and what
 * it was, never its current health, production or construction. It stays
 * until the player sees one of its tiles again.
 */
export interface RememberedBuilding extends Point {
  id: number;
  kind: EntityKind;
  owner: PlayerId;
}

/** A crystal field's amount as a player last saw it (#358). */
export interface RememberedDeposit {
  id: number;
  amount: number;
}

/**
 * A Smoke Screen (#630), public to both players. The cloud covers the tile's
 * surroundings from `startTick` for SMOKE_SCREEN_TICKS; the entry stays
 * listed until SMOKE_SCREEN_COOLDOWN_TICKS have passed, so it also holds its
 * owner's cooldown.
 */
export interface SmokeScreen {
  owner: PlayerId;
  /** Centre tile of the cloud. */
  tileX: number;
  tileY: number;
  /** The tick it was laid. */
  startTick: number;
}

/**
 * An Iron Curtain (#810), public to both players. It protected the caster's
 * entities around the tile from `startTick` for IRON_CURTAIN_TICKS; the
 * entry stays listed until IRON_CURTAIN_COOLDOWN_TICKS have passed, so it
 * also holds its owner's cooldown. Who is protected is kept on each entity.
 */
export interface IronCurtain {
  owner: PlayerId;
  /** Centre tile of the circle. */
  tileX: number;
  tileY: number;
  /** The tick it was cast. */
  startTick: number;
}

/** A storm called from a Storm Beacon, visible to both players until it lands. */
export interface StormStrike {
  owner: PlayerId;
  beaconId: number;
  /** Centre tile of the struck square. */
  tileX: number;
  tileY: number;
  /** The tick on which damage resolves. */
  impactTick: number;
}

/** A waypoint of a recon drone's route. */
export interface RouteTile {
  tileX: number;
  tileY: number;
}

/**
 * A recon drone (#370) flying one pass along its route. `leg` is the index of
 * the waypoint it is flying to; it is removed at the last waypoint or at
 * `endTick`, whichever comes first.
 */
export interface ReconFlight {
  /** Unique within the match, taken from the entity id sequence. */
  id: number;
  owner: PlayerId;
  headquartersId: number;
  /** Current position, in world units. */
  x: number;
  y: number;
  route: RouteTile[];
  leg: number;
  health: number;
  launchTick: number;
  endTick: number;
}

/**
 * The territory border (#365), row-major like `explored`. `owner` is -1 for
 * a neutral tile, otherwise the owning player. `progress` is the capture in
 * progress: positive toward player 0, negative toward player 1.
 */
export interface TerritoryState {
  owner: number[];
  progress: number[];
}

export type ObjectivePhase =
  | "neutral"
  | "capturing"
  | "controlled"
  | "contested"
  | "neutralizing"
  | "recovering";

/** Match-setup choice for Strategic Objective Control under Advanced Setup. */
export type StrategicObjectivesSetting = "recommended" | "enabled" | "disabled";

export function isStrategicObjectivesSetting(
  value: unknown,
): value is StrategicObjectivesSetting {
  return value === "recommended" || value === "enabled" || value === "disabled";
}

/**
 * Single source of truth for one Strategic Objective's runtime control state.
 * `progress` is in `0..CAPTURE_MAX` (integer fixed-tick units).
 */
export interface ObjectiveState {
  id: string;
  owner: PlayerId | null;
  progress: number;
  progressPlayer: PlayerId | null;
  contested: boolean;
  graceTicks: number;
}

export interface FreezeShot {
  owner: PlayerId;
  targetId: number;
  from: Point;
  launchTick: number;
}

export interface GameState {
  /** Absent in old snapshots: those games keep their original, shelter-free map. */
  garrisons?: import("./garrisons").Garrison[];
  tunnels: TunnelConnection[];
  cableCar?: CableCarState;
  airstrikes: AirstrikeFlight[];
  storms: StormStrike[];
  smokeScreens: SmokeScreen[];
  ironCurtains: IronCurtain[];
  wrecks: FallingWreck[];
  baseBlasts: BaseBlast[];
  drones: DroneFlight[];
  recons: ReconFlight[];
  mines: CrystalMine[];
  trenches: Trench[];
  /**
   * Each player's explored tiles, row-major like `map.terrain`: 1 once any of
   * the player's entities has seen the tile. Exploration is permanent.
   */
  explored: [number[], number[]];
  /**
   * Each player's tiles in sight on this tick, row-major like `map.terrain`
   * (#358): 1 where a tile's centre lies within the vision of one of the
   * player's living entities. With live sight, enemies are observed
   * only here; without it, every explored tile counts as in sight
   * (`sightOf` in the simulation).
   */
  visible: [number[], number[]];
  /** Each player's memory of enemy buildings seen, and not since disproved. */
  rememberedBuildings: [RememberedBuilding[], RememberedBuilding[]];
  /** Each player's memory of every crystal field's amount, by deposit id. */
  rememberedDeposits: [RememberedDeposit[], RememberedDeposit[]];
  /**
   * Live sight only (#358, #365): each player's territory owner per tile as
   * last seen (-1 neutral), row-major like `explored`. It starts from the
   * starting territory, which follows from where the headquarters stand, and
   * a tile updates whenever the player sees it. Out of sight the player is
   * shown this instead of the real owner, so the border never reveals an
   * enemy capturing ground the player cannot see. Absent in Classic.
   */
  rememberedTerritory?: [number[], number[]];
  supplyDrop: SupplyDrop | null;
  /** Absent only in snapshots made before territory; `restore` fills it. */
  territory?: TerritoryState;
  /** Strategic objective control states; omitted or empty when objectives are disabled. */
  objectives?: ObjectiveState[];
  /**
   * Live sight memory of last observed owner per objective id for each player.
   * Absent in Classic sight or when objectives are disabled.
   */
  rememberedObjectives?: [
    Record<string, PlayerId | null>,
    Record<string, PlayerId | null>,
  ];
  version: 1;
  seed: number;
  difficulty: Difficulty;
  randomState: number;
  tick: number;
  nextId: number;
  nextProductionId: number;
  map: Battlefield;
  entities: Entity[];
  players: [PlayerState, PlayerState];
  commands: GameCommand[];
  events: BattleEvent[];
  freezeShots?: FreezeShot[];
  outcome: "playing" | "blue" | "red" | "draw";
  /**
   * Game mode. Absent means a skirmish, so skirmish states and snapshots made
   * before modes existed are unchanged.
   */
  mode?: "survival" | "naval" | "laboratory" | "sandbox";
  /** Skirmish start; absent in legacy/Standard snapshots and other modes. */
  opening?: OpeningKind;
  /**
   * Live sight (#358), chosen when the match starts and the same for both
   * players: enemies are seen only within current sight, and explored ground
   * out of sight shows only what was last seen there. Absent means the
   * permanent shroud, so snapshots made before the choice existed load
   * unchanged.
   */
  liveSight?: true;
  /** Survival progress (issue #230); present exactly when `mode` is `"survival"`. */
  survival?: SurvivalState;
  /** Combat laboratory setup (issue #629); present exactly when `mode` is `"laboratory"`. */
  laboratory?: LaboratoryState;
  /** Floating tactical pontoon bridges (#684); omitted until the first pontoon is started. */
  pontoons?: PontoonBridge[];
  /** Monotonic counter incremented when a pontoon completes or collapses (#684). */
  pontoonVersion?: number;
  /** Sandbox settings (issue #725); present exactly when `mode` is `"sandbox"`. */
  sandbox?: SandboxState;
}

/**
 * How red behaves in a Sandbox (#725). Off and Passive differ only at the
 * start (Off has no red base); in both, red units hold position and red
 * plans nothing. Active runs the ordinary opponent at `GameState.difficulty`.
 */
export type SandboxOpponent = "off" | "passive" | "active";

/** The opponent choices a player picks in a Sandbox. */
export type SandboxOpponentSetting = "off" | "passive" | Difficulty;

/** Sandbox practice settings (#725). */
export interface SandboxState {
  opponent: SandboxOpponent;
  /** Both sides' credits are refilled every tick while this is on. */
  unlimitedCredits: boolean;
  /** Blue has been given the whole map as explored ground (one-way). */
  mapRevealed: boolean;
}

/** The two squads of a combat laboratory fight, blue's first. */
export interface LaboratorySetup {
  /** Each side's unit kinds; a unit's place in its list picks its starting tile. */
  squads: [UnitKind[], UnitKind[]];
}

/**
 * Only the setup is stored: credit values, survivors and elapsed time follow
 * from it and the match, so a rerun of the same setup is the same fight.
 */
export interface LaboratoryState {
  setup: LaboratorySetup;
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
