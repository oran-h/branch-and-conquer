import type { Entity, Point } from "@bac/shared";
import { DIRECTIONS, directionFrame } from "../art/units3d/direction";

// One Run_Gun cycle lasts about 0.73 seconds at the Sentinel's normal speed.
const STRIDE_LENGTH = 1250;
const RUN_POSES = 8;

export interface PreviousPosition extends Point {
  stride?: number;
}

/** Capture the start of a simulation step, even if multiple steps precede a draw. */
export function capturePositions(
  entities: readonly Pick<Entity, "id" | "kind" | "x" | "y">[],
  previous: ReadonlyMap<number, PreviousPosition>,
): Map<number, PreviousPosition> {
  const positions = new Map<number, PreviousPosition>();
  for (const { id, kind, x, y } of entities) {
    const position: PreviousPosition = { x, y };
    const last = kind === "soldier" ? previous.get(id) : undefined;
    if (last && (x !== last.x || y !== last.y)) {
      position.stride =
        ((last.stride ?? 0) + Math.hypot(x - last.x, y - last.y)) %
        STRIDE_LENGTH;
    }
    positions.set(id, position);
  }
  return positions;
}

/** Row zero is standing. Each subsequent row is one pose in all 16 headings. */
export function sentinelFrame(
  facing: number,
  start: PreviousPosition | undefined,
  end: Point,
  interpolation: number,
): number {
  const direction = directionFrame(facing);
  if (!start || (end.x === start.x && end.y === start.y)) return direction;
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const stride =
    ((start.stride ?? 0) + distance * interpolation) % STRIDE_LENGTH;
  const pose = Math.floor((stride / STRIDE_LENGTH) * RUN_POSES);
  return (1 + pose) * DIRECTIONS + direction;
}
