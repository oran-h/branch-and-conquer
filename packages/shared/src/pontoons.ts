import type { PlayerId } from "./world";

export interface PontoonTile {
  readonly tileX: number;
  readonly tileY: number;
}

export type PontoonStatus = "building" | "active";

export interface PontoonBridge {
  readonly id: number;
  readonly owner: PlayerId;
  readonly tiles: readonly PontoonTile[];
  readonly nearBank: PontoonTile;
  readonly farBank: PontoonTile;
  status: PontoonStatus;
  progress: number;
  readonly buildTicks: number;
  health: number;
  readonly maxHealth: number;
  readonly builderId: number;
}
