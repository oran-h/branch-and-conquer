import { SCATTERED_AIRSTRIKE_COST } from "@bac/content";
import { TILE, type Point } from "@bac/shared";
import {
  airstrikeAvailability,
  headquarters,
  validScatteredTargets,
} from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";
import { airstrikeFootprint, type AimedTile } from "./airstrike-footprint";

let targetingHQ: number | undefined;
let scattered = false;
let targets: AimedTile[] = [];

export function targetingScatteredAirstrike(): boolean {
  return targetingAirstrike() && scattered;
}

export function scatteredTargets(): readonly AimedTile[] {
  return targetingScatteredAirstrike() ? targets : [];
}

function scatteredPrompt(): string {
  return `Scattered Airstrike · ${targets.length}/3 · ${targets.length === 3 ? "Confirm or cancel." : "Choose distinct tiles within 7×7."}`;
}

export function confirmScatteredAirstrike(): void {
  if (
    !targetingScatteredAirstrike() ||
    targetingHQ === undefined ||
    targets.length !== 3
  )
    return;
  if (
    issue({ type: "scattered-airstrike", headquartersId: targetingHQ, targets })
  ) {
    cancelAirstrike();
    view.message = "Scattered Airstrike inbound.";
  }
}

function ownHQ() {
  return headquarters(view.state, 0);
}

const AIRSTRIKE_PROMPT =
  "Click the center of the run. Escape or right click cancels.";
const AIRSTRIKE_CANCELLED = "Airstrike cancelled.";

export function targetingAirstrike(): boolean {
  if (
    targetingHQ !== undefined &&
    (ownHQ()?.id !== targetingHQ || view.state.outcome !== "playing")
  ) {
    const prompt = scattered ? scatteredPrompt() : AIRSTRIKE_PROMPT;
    cancelAirstrike();
    // The headquarters is no longer selected (#507): stop asking for a
    // target, but keep any newer message, such as the match result.
    if (view.message === prompt) view.message = AIRSTRIKE_CANCELLED;
  }
  return targetingHQ !== undefined;
}
export function cancelAirstrike(): void {
  targetingHQ = undefined;
  scattered = false;
  targets = [];
}
registerTargeting("airstrike", cancelAirstrike, targetingAirstrike);

/**
 * While aiming, the tiles a click at `world` would hit. `world` must be the
 * integer destination a click there would produce (`pointerWorld` rounds it
 * the way `BattlefieldInput` does), so the same `floor(/ TILE)` as
 * `handleAirstrikeClick` picks the same tile. Empty when not aiming or when the
 * pointer is not over the map. The preview is local: it issues nothing.
 */
export function airstrikeAim(world: Point | undefined): AimedTile[] {
  if (!targetingAirstrike()) return [];
  if (scattered) return [...targets];
  if (!world) return [];
  return airstrikeFootprint(
    0,
    Math.floor(world.x / TILE),
    Math.floor(world.y / TILE),
    view.state.map,
  );
}

export function toggleAirstrike(useScattered = false): void {
  if (targetingAirstrike() && scattered === useScattered) {
    cancelAirstrike();
    view.message = AIRSTRIKE_CANCELLED;
    return;
  }
  const hq = ownHQ();
  if (!hq || !view.started || view.paused || view.state.outcome !== "playing")
    return;
  const result = airstrikeAvailability(
    view.state,
    0,
    hq.id,
    true,
    useScattered ? SCATTERED_AIRSTRIKE_COST : undefined,
  );
  if (!result.ok) {
    refuse(result.reason);
    return;
  }
  enterTargeting("airstrike");
  targetingHQ = hq.id;
  scattered = useScattered;
  targets = [];
  view.message = scattered ? scatteredPrompt() : AIRSTRIKE_PROMPT;
}

export function handleAirstrikeClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!targetingAirstrike() || targetingHQ === undefined) return false;
  if (button === 2) {
    cancelAirstrike();
    view.message = AIRSTRIKE_CANCELLED;
  } else if (button === 0 && !dragged && scattered) {
    if (targets.length === 3) return true;
    const tile = {
      tileX: Math.floor(destination.x / TILE),
      tileY: Math.floor(destination.y / TILE),
    };
    const next = [...targets, tile];
    if (validScatteredTargets(view.state, next, next.length)) {
      targets = next;
      view.message = scatteredPrompt();
    } else {
      view.message = `Scattered Airstrike · ${targets.length}/3 · Choose a different tile within 7×7.`;
    }
  } else if (button === 0 && !dragged) {
    if (
      issue({
        type: "airstrike",
        headquartersId: targetingHQ,
        tileX: Math.floor(destination.x / TILE),
        tileY: Math.floor(destination.y / TILE),
      })
    ) {
      cancelAirstrike();
      view.message = "Airstrike inbound.";
    }
  }
  return true;
}
