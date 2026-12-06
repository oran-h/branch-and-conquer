import { showCommandTab } from "../ui/command-tabs";
import { TILE, type ConstructibleKind, type Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";

/** What the status line says while a site is chosen. */
function siteHint(kind: ConstructibleKind): string {
  if (kind === "refinery")
    return "Choose explored ground near active crystals. Escape or right click cancels.";
  if (kind === "observation-tower")
    return "Choose a site in your territory; the dotted ring shows what it will reveal once built. Escape or right click cancels.";
  if (kind === "crystal-extractor")
    return "Choose a site within 2 tiles of a crystal field no extractor mines yet; the ringed field is the one it will mine. Escape or right click cancels.";
  return kind === "port"
    ? "Choose a site for the Port on a river bank. Escape or right click cancels."
    : `Choose a site for the ${DEFINITIONS[kind].name} near your headquarters. Escape or right click cancels.`;
}
import { buildReadiness, reachableWater, siteCheck } from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { sound } from "../audio";
import { enterTargeting, registerTargeting } from "./targeting";
import { buildShortcutDecision } from "./action-shortcuts";

/** Building being placed, if the player is choosing a site. */
let placing: ConstructibleKind | undefined;
/** Tile under the pointer while placing, for the preview. */
let hover: { tileX: number; tileY: number } | undefined;
let hoverMessage: string | undefined;

function canPlaceNow(): boolean {
  return view.started && !view.paused && view.state.outcome === "playing";
}

export function placingBuilding(): ConstructibleKind | undefined {
  if (placing && !canPlaceNow()) cancelPlacement();
  return placing;
}

export function hoveredTile(): { tileX: number; tileY: number } | undefined {
  return hover;
}

export function cancelPlacement(): void {
  placing = undefined;
  hover = undefined;
  hoverMessage = undefined;
}
registerTargeting(
  "placement",
  cancelPlacement,
  () => placingBuilding() !== undefined,
);

/** Starts or stops choosing a site for `kind`. */
export function togglePlacement(kind: ConstructibleKind): void {
  if (placing === kind) {
    cancelPlacement();
    view.message = "Construction cancelled.";
    sound("cancel");
    return;
  }
  if (!canPlaceNow()) return;
  // Credits and cooldown are checked before choosing a site; the site later.
  const ready = buildReadiness(view.state, 0, kind);
  if (!ready.ok) {
    refuse(ready.reason);
    sound("error");
    return;
  }
  enterTargeting("placement");
  hover = undefined;
  placing = kind;
  view.message = siteHint(kind);
}

/**
 * Keyboard building (F, Q, Z): only while the headquarters is selected, then
 * exactly what the Build button does, so a second press cancels and an
 * unaffordable building shows the same reason.
 */
export function buildFromShortcut(kind: ConstructibleKind): void {
  const decision = buildShortcutDecision(view);
  if (!decision.ok) {
    if (decision.reason) view.message = decision.reason;
    return;
  }
  showCommandTab("buildings");
  togglePlacement(kind);
}

/**
 * What a Port's ships will be able to reach from a site. Ships stay on the
 * water joined to the site, so a small lake or canal is said to be a trap.
 */
function reachNote(kind: ConstructibleKind, tileX: number, tileY: number) {
  if (kind !== "port") return "";
  const tiles = reachableWater(view.state, tileX, tileY);
  return tiles < SMALL_WATER_TILES
    ? ` Its ships stay in this small lake of ${tiles} water tiles.`
    : ` Its ships can sail ${tiles} water tiles from here.`;
}

/** Below this, the water is a lake or canal that does not lead anywhere. */
const SMALL_WATER_TILES = 100;

/** Tracks the pointer so the preview and status line follow it. */
export function updatePlacementHover(world: Point | undefined): void {
  if (!world) {
    if (hover && placingBuilding()) view.message = siteHint(placing!);
    hover = undefined;
    hoverMessage = undefined;
    return;
  }
  const tileX = Math.floor(world.x / TILE),
    tileY = Math.floor(world.y / TILE);
  const kind = placingBuilding();
  if (!kind) return;
  const site = siteCheck(view.state, 0, kind, tileX, tileY);
  const message = site.ok
    ? `Left click to build the ${DEFINITIONS[kind].name}.${reachNote(kind, tileX, tileY)}`
    : site.reason;
  if (
    hover?.tileX !== tileX ||
    hover.tileY !== tileY ||
    hoverMessage !== message
  )
    view.message = message;
  hover = { tileX, tileY };
  hoverMessage = message;
}

/** Handles a battlefield click while placing; returns whether it was consumed. */
export function handlePlacementClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  const kind = placingBuilding();
  if (!kind) return false;
  if (button === 2) {
    cancelPlacement();
    view.message = "Construction cancelled.";
    sound("cancel");
  } else if (button === 0 && !dragged) {
    if (
      issue({
        type: "build",
        buildingKind: kind,
        tileX: Math.floor(destination.x / TILE),
        tileY: Math.floor(destination.y / TILE),
      })
    ) {
      cancelPlacement();
      view.message = `${DEFINITIONS[kind].name} under construction.`;
    }
  }
  return true;
}
