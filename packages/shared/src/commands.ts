import type { PlayerId, Point } from "./world";
import type { ConstructibleKind, UnitKind, UnitUpgradeKind } from "./entities";
import type { TunnelTile } from "./tunnels";
import type { CableCarStation, UpgradeKind } from "./state";

export interface CommandBase {
  playerId: PlayerId;
  tick: number;
}

export type GameCommand =
  | (CommandBase & { type: "build-tunnel"; start: TunnelTile; end: TunnelTile })
  | (CommandBase & {
      type: "enter-tunnel";
      entityIds: number[];
      entranceId: number;
    })
  | (CommandBase & { type: "place-mine"; sentinelId: number })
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
      queued?: boolean;
    })
  | (CommandBase & { type: "patrol"; entityIds: number[]; destination: Point })
  | (CommandBase & { type: "attack"; entityIds: number[]; targetId: number })
  | (CommandBase & { type: "escort"; entityIds: number[]; targetId: number })
  | (CommandBase & { type: "harvest"; entityIds: number[]; depositId: number })
  | (CommandBase & {
      type: "clear-obstacle";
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
  /** Puts every Sentinel aboard a Troop Transport back on the field (#392). */
  | (CommandBase & { type: "unload"; entityIds: number[] })
  /** Sends UAVs home to rearm before their munitions run out (#589). */
  | (CommandBase & { type: "rearm"; entityIds: number[] })
  | (CommandBase & { type: "stop"; entityIds: number[] })
  | (CommandBase & { type: "camouflage"; entityIds: number[] })
  | (CommandBase & {
      type: "board-cable-car";
      station: CableCarStation;
      entityIds: number[];
    })
  | (CommandBase & { type: "sell"; entityIds: number[] })
  | (CommandBase & {
      type: "upgrade-unit";
      upgrade: UnitUpgradeKind;
      entityIds: number[];
    })
  | (CommandBase & { type: "produce"; headquartersId: number; kind: UnitKind })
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
    });

export type CommandResult = { ok: true } | { ok: false; reason: string };

export type WithoutMetadata<C> = C extends unknown
  ? Omit<C, "playerId" | "tick">
  : never;

export type PlayerCommand = WithoutMetadata<GameCommand>;
