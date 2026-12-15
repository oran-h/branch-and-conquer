import { TILE, type Point } from "@bac/shared";
import { headquarters, smokeAvailability } from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

// Laying a Smoke Screen from the headquarters (#630): press the button,
// then click a tile you have explored.

let targetingHQ: number | undefined;

const ownHQ = () => headquarters(view.state, 0);

/** Whether the player is choosing where to lay a Smoke Screen. */
export function targetingSmoke(): boolean {
  if (
    targetingHQ !== undefined &&
    (ownHQ()?.id !== targetingHQ ||
      !view.selected.includes(targetingHQ) ||
      view.state.outcome !== "playing")
  )
    targetingHQ = undefined;
  return targetingHQ !== undefined;
}

export function cancelSmoke(): void {
  targetingHQ = undefined;
}
registerTargeting("smoke", cancelSmoke, targetingSmoke);

/** While aiming, the tile a click at `world` would smoke (preview only). */
export function smokeAim(
  world: Point | undefined,
): { tileX: number; tileY: number } | undefined {
  if (!world || !targetingSmoke()) return undefined;
  const tileX = Math.floor(world.x / TILE),
    tileY = Math.floor(world.y / TILE);
  const { width, height } = view.state.map;
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height)
    return undefined;
  return { tileX, tileY };
}

export function toggleSmoke(): void {
  if (targetingSmoke()) {
    cancelSmoke();
    view.message = "Smoke Screen cancelled.";
    return;
  }
  const hq = ownHQ();
  if (!hq || !view.started || view.paused || view.state.outcome !== "playing")
    return;
  const result = smokeAvailability(view.state, 0, hq.id);
  if (!result.ok) {
    refuse(result.reason);
    return;
  }
  enterTargeting("smoke");
  targetingHQ = hq.id;
  view.message =
    "Click explored ground to lay the smoke. Escape or right click cancels.";
}

export function handleSmokeClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!targetingSmoke() || targetingHQ === undefined) return false;
  if (button === 2) {
    cancelSmoke();
    view.message = "Smoke Screen cancelled.";
  } else if (button === 0 && !dragged) {
    if (
      issue({
        type: "smoke-screen",
        headquartersId: targetingHQ,
        tileX: Math.floor(destination.x / TILE),
        tileY: Math.floor(destination.y / TILE),
      })
    ) {
      cancelSmoke();
      view.message =
        "Smoke laid. No ground direct fire crosses its edge for 15 seconds.";
    }
  }
  return true;
}
