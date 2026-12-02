import type { Entity } from "./entities";
import type { PlayerId, Point } from "./world";

/** A map-placed shelter. Occupants are absent from the surface entity list. */
export interface Garrison extends Point {
  id: number;
  health: number;
  owner: PlayerId | null;
  occupants: Entity[];
  exitBlocked: boolean;
}
