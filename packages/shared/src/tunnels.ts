import type { PlayerId, Point } from "./world";

export interface TunnelTile {
  tileX: number;
  tileY: number;
}

/** Tile-centered cardinal route, including both entrances. IDs share nextId. */
export interface TunnelConnection {
  id: number;
  owner: PlayerId;
  entrances: [number, number];
  route: Point[];
  cost: number;
  /** Total duration quoted when this connection was bought, for progress/refunds. */
  buildTicks: number;
  collapsed: boolean;
}

/** Progress from route[0], in integer world units, independent of direction. */
export interface TunnelTransit {
  id: number;
  entry: 0 | 1;
  progress: number;
}
