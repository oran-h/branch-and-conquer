import type { PlayerId, Point } from "./world";
import type {
  ConstructibleKind,
  RallyCategory,
  SniperTargetPriority,
  UnitKind,
  UnitUpgradeKind,
} from "./entities";
import type { TunnelTile } from "./tunnels";
import type {
  CableCarStation,
  SandboxOpponentSetting,
  UpgradeKind,
} from "./state";

export interface CommandBase {
  playerId: PlayerId;
  tick: number;
}

export type GameCommand =
  | (CommandBase & {
      /** Sandbox-only practice settings (#725); each field is optional. */
      type: "sandbox-settings";
      opponent?: SandboxOpponentSetting;
      unlimitedCredits?: boolean;
      revealMap?: true;
    })
  | (CommandBase & {
      type: "smoke-screen";
      headquartersId: number;
      tileX: number;
      tileY: number;
    })
  /** Makes the caster's units and buildings around a tile invulnerable (#810). */
  | (CommandBase & {
      type: "iron-curtain";
      headquartersId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & { type: "capture"; entityIds: number[]; buildingId: number })
  | (CommandBase & {
      type: "infiltrate";
      entityIds: number[];
      refineryId: number;
    })
  | (CommandBase & { type: "set-ambush"; entityIds: number[]; center: Point })
  | (CommandBase & { type: "cancel-ambush"; entityIds: number[] })
  | (CommandBase & {
      type: "enter-garrison";
      entityIds: number[];
      garrisonId: number;
    })
  | (CommandBase & {
      type: "attack-garrison";
      entityIds: number[];
      garrisonId: number;
    })
  | (CommandBase & { type: "exit-garrison"; garrisonId: number })
  | (CommandBase & { type: "build-tunnel"; start: TunnelTile; end: TunnelTile })
  | (CommandBase & {
      type: "enter-tunnel";
      entityIds: number[];
      entranceId: number;
    })
  | (CommandBase & { type: "place-mine"; sentinelId: number })
  | (CommandBase & { type: "combat-stim"; entityIds: number[] })
  | (CommandBase & { type: "base-blast"; headquartersId: number })
  | (CommandBase & {
      type: "dig-trench";
      sentinelId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "fill-trench";
      sentinelId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "airstrike";
      headquartersId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "scattered-airstrike";
      headquartersId: number;
      targets: { tileX: number; tileY: number }[];
    })
  | (CommandBase & {
      type: "storm-strike";
      beaconId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "launch-recon";
      headquartersId: number;
      route: { tileX: number; tileY: number }[];
    })
  | (CommandBase & {
      type: "launch-drone";
      headquartersId: number;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "move" | "attack-move";
      entityIds: number[];
      destination: Point;
      lineEnd?: Point;
      queued?: boolean;
    })
  | (CommandBase & { type: "patrol"; entityIds: number[]; destination: Point })
  | (CommandBase & { type: "freeze-shot"; trooperId: number; targetId: number })
  | (CommandBase & { type: "attack"; entityIds: number[]; targetId: number })
  | (CommandBase & { type: "escort"; entityIds: number[]; targetId: number })
  | (CommandBase & { type: "harvest"; entityIds: number[]; depositId: number })
  | (CommandBase & {
      type: "clear-obstacle";
      entityIds: number[];
      tileX: number;
      tileY: number;
    })
  | (CommandBase & {
      type: "build-pontoon";
      entityIds: number[];
      tileX: number;
      tileY: number;
    })
  | (CommandBase & { type: "return-cargo"; harvesterId: number })
  /** Sends Sentinels to board a Troop Transport (#392). */
  | (CommandBase & {
      type: "board";
      entityIds: number[];
      transportId: number;
    })
  /** Sends damaged vehicles into the player's Repair Depot (#747). */
  | (CommandBase & {
      type: "enter-repair-depot";
      entityIds: number[];
      depotId: number;
    })
  /** Puts every Sentinel aboard a Troop Transport back on the field (#392). */
  | (CommandBase & { type: "unload"; entityIds: number[] })
  /** Sends UAVs home to rearm before their munitions run out (#589). */
  | (CommandBase & { type: "rearm"; entityIds: number[] })
  /** Spreads the selected infantry apart, each on its own move order (#756). */
  | (CommandBase & { type: "scatter"; entityIds: number[] })
  | (CommandBase & { type: "stop"; entityIds: number[] })
  | (CommandBase & { type: "hold-position"; entityIds: number[] })
  | (CommandBase & { type: "camouflage"; entityIds: number[] })
  | (CommandBase & {
      type: "board-cable-car";
      station: CableCarStation;
      entityIds: number[];
    })
  | (CommandBase & { type: "sell"; entityIds: number[] })
  | (CommandBase & {
      type: "set-repeat";
      headquartersId: number;
      kind: UnitKind | null;
    })
  | (CommandBase & {
      type: "upgrade-unit";
      upgrade: UnitUpgradeKind;
      entityIds: number[];
    })
  | (CommandBase & { type: "produce"; headquartersId: number; kind: UnitKind })
  | (CommandBase & {
      type: "reorder-production";
      headquartersId: number;
      productionId: number;
      adjacentId: number;
      direction: "up" | "down";
    })
  | (CommandBase & {
      type: "cancel";
      headquartersId: number;
      productionId?: number;
    })
  | (CommandBase & {
      type: "build";
      buildingKind: ConstructibleKind;
      tileX: number;
      tileY: number;
    })
  | (CommandBase & { type: "cancel-build"; buildingId: number })
  | (CommandBase & {
      type: "sniper-priority";
      buildingId: number;
      priority: SniperTargetPriority;
    })
  | (CommandBase & { type: "repair"; buildingId: number })
  | (CommandBase & {
      type: "research";
      headquartersId: number;
      upgrade: UpgradeKind;
    })
  | (CommandBase & {
      type: "scan";
      headquartersId: number;
    })
  | (CommandBase & {
      type: "set-rally";
      headquartersId: number;
      destination: Point;
      /** Set only this category's rally point (#544), not the default. */
      category?: RallyCategory;
    })
  | (CommandBase & {
      /** Drops a category's rally point (#544): it uses the default again. */
      type: "clear-rally";
      headquartersId: number;
      category: RallyCategory;
    });

export type CommandResult = { ok: true } | { ok: false; reason: string };

export type WithoutMetadata<C> = C extends unknown
  ? Omit<C, "playerId" | "tick">
  : never;

export type PlayerCommand = WithoutMetadata<GameCommand>;
