import { TILE, type Entity, type Point } from "@bac/shared";
import { TRENCH_COST } from "@bac/content";
import {
  trenchReadiness,
  validateTrench,
  validateFillTrench,
} from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

let diggingSentinel: number | undefined;
let mode: "dig" | "fill" = "dig";

export const trenchMode = () => mode;
let trenchHover: { tileX: number; tileY: number } | undefined;

export function hoveredTrenchTile():
  { tileX: number; tileY: number } | undefined {
  return trenchHover;
}

export function updateTrenchHover(world: Point | undefined): void {
  if (targetingTrench() === undefined || !world) {
    trenchHover = undefined;
    return;
  }
  trenchHover = {
    tileX: Math.floor(world.x / TILE),
    tileY: Math.floor(world.y / TILE),
  };
}

function selectedSentinel(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] &&
      e.owner === 0 &&
      (e.kind === "soldier" || e.kind === "shielded-sentinel") &&
      e.health > 0 &&
      !e.tunnel,
  );
}

const TRENCH_PROMPT =
  "Click an open tile within 2 tiles to dig a trench. Escape or right click cancels.";
const TRENCH_CANCELLED = "Trench digging cancelled.";
const fillPrompt = () =>
  `Click an adjacent friendly trench to fill it for a ${Math.floor(TRENCH_COST / 2)}-credit refund. Escape or right click cancels.`;

/** Active Sentinel ID while aiming a trench, or undefined when not targeting. */
export function targetingTrench(): number | undefined {
  if (
    diggingSentinel !== undefined &&
    (selectedSentinel()?.id !== diggingSentinel ||
      view.state.outcome !== "playing")
  ) {
    diggingSentinel = undefined;
    trenchHover = undefined;
    // The selection changed or the Sentinel died (#507): stop asking for a
    // tile, but keep any newer message, such as the match result.
    if (view.message === TRENCH_PROMPT || view.message === fillPrompt())
      view.message =
        mode === "fill" ? "Trench filling cancelled." : TRENCH_CANCELLED;
  }
  return diggingSentinel;
}

export function cancelTrench(): void {
  diggingSentinel = undefined;
  trenchHover = undefined;
}
registerTargeting(
  "trench",
  cancelTrench,
  () => targetingTrench() !== undefined,
);

export function toggleTrench(nextMode: "dig" | "fill" = "dig"): void {
  if (targetingTrench() !== undefined && mode === nextMode) {
    cancelTrench();
    view.message =
      mode === "fill"
        ? "Trench filling cancelled."
        : "Trench digging cancelled.";
    return;
  }
  const sentinel = selectedSentinel();
  if (
    !sentinel ||
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing"
  )
    return;
  const ready =
    nextMode === "dig"
      ? trenchReadiness(view.state, 0, sentinel.id)
      : { ok: true as const };
  if (!ready.ok) {
    refuse(ready.reason);
    return;
  }
  enterTargeting("trench");
  diggingSentinel = sentinel.id;
  mode = nextMode;
  view.message = nextMode === "fill" ? fillPrompt() : TRENCH_PROMPT;
}

export function handleTrenchClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  const sentinelId = targetingTrench();
  if (sentinelId === undefined) return false;
  if (button === 2) {
    cancelTrench();
    view.message =
      mode === "fill"
        ? "Trench filling cancelled."
        : "Trench digging cancelled.";
    return true;
  }
  if (button === 0 && !dragged) {
    const tileX = Math.floor(destination.x / TILE);
    const tileY = Math.floor(destination.y / TILE);
    const check =
      mode === "fill"
        ? validateFillTrench(view.state, 0, sentinelId, tileX, tileY)
        : validateTrench(view.state, 0, sentinelId, tileX, tileY);
    if (!check.ok) {
      refuse(check.reason);
      return true;
    }
    if (
      issue({
        type: mode === "fill" ? "fill-trench" : "dig-trench",
        sentinelId,
        tileX,
        tileY,
      })
    ) {
      view.message =
        mode === "fill"
          ? `Trench filled; ${Math.floor(TRENCH_COST / 2)} credits refunded.`
          : "Trench dug.";
      cancelTrench();
    }
    return true;
  }
  return false;
}
