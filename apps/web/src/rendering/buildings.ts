import type Phaser from "phaser";
import {
  TILE,
  VANTAGE_BUILD_RADIUS_TILES,
  type ConstructibleKind,
  type Entity,
  type EntityKind,
  type GameState,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, REFINERY_RADIUS_TILES, REPAIR_TICKS } from "@bac/content";
import {
  controlledVantagePoints,
  extractorClaim,
  footprintTiles,
  headquarters,
  isBuilding,
  pointExplored,
  maxEffectiveRange,
  siteCheck,
} from "@bac/simulation";
import { PRESENTATION } from "../art/presentation";
import { coverageStyle } from "./coverage-style";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

type Graphics = Phaser.GameObjects.Graphics;

const VALID = 0xbad787;
const INVALID = 0xf2735e;
/** The Observation Tower's reveal ring (#351): amber dots, not a weapon ring. */
const SIGHT = 0xf5d36b;
const SIGHT_DOTS = 72;

let drawnSight: { tileX: number; tileY: number; radius: number } | undefined;

/** The reveal ring the last frame's tower preview drew, in world units. */
export function drawnSightPreview():
  { tileX: number; tileY: number; radius: number } | undefined {
  return drawnSight;
}

/**
 * Where an Observation Tower would explore once built: a faint disc under a
 * ring of round dots, unlike the solid weapon-range circle and the dashed
 * coverage of existing defenses.
 */
function drawSightRing(
  g: Graphics,
  tileX: number,
  tileY: number,
  vision: number,
): void {
  const x = (tileX + 0.5) * TILE_PIXELS,
    y = (tileY + 0.5) * TILE_PIXELS,
    radius = vision * scale;
  g.fillStyle(SIGHT, 0.06);
  g.fillCircle(x, y, radius);
  g.fillStyle(SIGHT, 0.85);
  for (let i = 0; i < SIGHT_DOTS; i++) {
    const a = (i / SIGHT_DOTS) * Math.PI * 2;
    g.fillCircle(x + Math.cos(a) * radius, y + Math.sin(a) * radius, 2);
  }
  drawnSight = { tileX, tileY, radius: vision };
}

/**
 * The reach of the player's finished defenses: blue dashes for those that
 * also protect the ground, violet dots for air-only ones like the Iron Dome,
 * which must not look like ground cover (#490).
 */
function drawExistingCoverage(g: Graphics, state: GameState): void {
  for (const entity of state.entities) {
    const definition = DEFINITIONS[entity.kind];
    if (
      entity.owner !== 0 ||
      entity.health <= 0 ||
      entity.construction > 0 ||
      definition.behavior !== "defense" ||
      !definition.weapon
    )
      continue;

    const x = entity.x * scale;
    const y = entity.y * scale;
    const radius = definition.weapon.range * scale;
    const style = coverageStyle(entity.kind);
    const step = (Math.PI * 2) / style.marks;
    g.lineStyle(style.width, style.color, style.alpha);
    g.beginPath();
    for (let mark = 0; mark < style.marks; mark++) {
      const start = mark * step;
      g.moveTo(x + Math.cos(start) * radius, y + Math.sin(start) * radius);
      g.arc(x, y, radius, start, start + step * style.drawn);
    }
    g.strokePath();
  }
}

let drawnClaim: number | undefined;

/** The crystal field the last frame's extractor preview ringed (#350). */
export function drawnExtractorClaim(): number | undefined {
  return drawnClaim;
}

/**
 * Placement preview: the build range around the relevant landmarks, the footprint
 * under the pointer (green when legal, red otherwise) and the building's
 * weapon range. Blue dashed rings show the nominal range of existing defenses
 * that protect the ground; violet dotted rings show air-only ones (#490).
 * Uses the simulation's own site rules.
 */
export function drawPlacementPreview(
  g: Graphics,
  state: GameState,
  kind: ConstructibleKind,
  hover: { tileX: number; tileY: number } | undefined,
): void {
  drawnSight = undefined;
  drawnClaim = undefined;
  const hq = headquarters(state, 0);
  if (!hq) return;
  drawExistingCoverage(g, state);
  if (kind === "refinery") {
    for (const deposit of state.map.deposits) {
      if (deposit.amount <= 0 || !pointExplored(state, 0, deposit)) continue;
      const radius = (REFINERY_RADIUS_TILES + 0.5) * TILE_PIXELS;
      g.fillStyle(VALID, 0.05);
      g.fillCircle(deposit.x * scale, deposit.y * scale, radius);
      g.lineStyle(1.5, VALID, 0.55);
      g.strokeCircle(deposit.x * scale, deposit.y * scale, radius);
    }
  } else {
    // Territory (#365): the border itself shows where to build, so there is
    // no headquarters radius to draw; a held Vantage Point keeps its circle.
    for (const vp of kind === "port" ? [] : controlledVantagePoints(state, 0)) {
      const vx = (vp.tileX + 0.5) * TILE_PIXELS;
      const vy = (vp.tileY + 0.5) * TILE_PIXELS;
      g.fillStyle(VALID, 0.06);
      g.fillCircle(vx, vy, (VANTAGE_BUILD_RADIUS_TILES + 0.5) * TILE_PIXELS);
      g.lineStyle(1.5, VALID, 0.65);
      g.strokeCircle(vx, vy, (VANTAGE_BUILD_RADIUS_TILES + 0.5) * TILE_PIXELS);
    }
  }
  if (!hover) return;
  const ok = siteCheck(state, 0, kind, hover.tileX, hover.tileY).ok;
  const color = ok ? VALID : INVALID;
  if (kind === "observation-tower")
    drawSightRing(g, hover.tileX, hover.tileY, DEFINITIONS[kind].vision);
  // A Crystal Extractor (#350): ring the field this site would claim.
  if (kind === "crystal-extractor" && ok) {
    const claim = extractorClaim(state, 0, hover.tileX, hover.tileY);
    const field =
      claim.ok && state.map.deposits.find((d) => d.id === claim.depositId);
    if (field) {
      drawnClaim = field.id;
      g.lineStyle(2.5, VALID, 0.95);
      g.strokeCircle(field.x * scale, field.y * scale, TILE_PIXELS * 0.9);
      g.lineBetween(
        (hover.tileX + 0.5) * TILE_PIXELS,
        (hover.tileY + 0.5) * TILE_PIXELS,
        field.x * scale,
        field.y * scale,
      );
    }
  }
  for (const { x, y } of footprintTiles(kind, hover.tileX, hover.tileY)) {
    g.fillStyle(color, 0.28);
    g.fillRect(
      x * TILE_PIXELS + 2,
      y * TILE_PIXELS + 2,
      TILE_PIXELS - 4,
      TILE_PIXELS - 4,
    );
    g.lineStyle(1.5, color, 0.9);
    g.strokeRect(
      x * TILE_PIXELS + 2,
      y * TILE_PIXELS + 2,
      TILE_PIXELS - 4,
      TILE_PIXELS - 4,
    );
  }
  const baseRange = DEFINITIONS[kind].weapon?.range ?? 0;
  if (baseRange > 0) {
    const range = maxEffectiveRange(
      state,
      {
        x: (hover.tileX + 0.5) * TILE,
        y: (hover.tileY + 0.5) * TILE,
        owner: 0,
      },
      baseRange,
    );
    g.lineStyle(1, color, 0.45);
    g.strokeCircle(
      (hover.tileX + 0.5) * TILE_PIXELS,
      (hover.tileY + 0.5) * TILE_PIXELS,
      range * scale,
    );
  }
}

/**
 * Gun barrel for defensive buildings, aimed along the simulation's facing,
 * and, for slow-firing ones, a ring that fills until the next shot so
 * attackers can see the window to close in.
 */
export function drawBarrel(
  g: Graphics,
  building: Entity,
  x: number,
  y: number,
  tick: number,
): void {
  const presentation = PRESENTATION[building.kind];
  const barrel = presentation.barrel;
  if (!barrel || DEFINITIONS[building.kind].behavior !== "defense") return;
  const pivotY = y - barrel.pivotY;
  if (barrel.baked) {
    if (presentation.reloadRing && building.construction === 0)
      drawReloadRing(g, reloadProgress(building, tick), x, pivotY);
    return;
  }
  const { length, width } = barrel;
  const end = muzzle(building.kind, x, y, building.facing)!;
  // The bright core stops one pixel short of the dark outline's end.
  const core = (length - 1) / length;
  g.lineStyle(width, 0x17282a, 1);
  g.lineBetween(x, pivotY, end.x, end.y);
  g.lineStyle(width / 2, building.construction > 0 ? 0x6f7f72 : 0xa8bbb0, 1);
  g.lineBetween(
    x,
    pivotY,
    x + (end.x - x) * core,
    pivotY + (end.y - pivotY) * core,
  );
  if (presentation.reloadRing && building.construction === 0)
    drawReloadRing(g, reloadProgress(building, tick), x, pivotY);
}

/**
 * Screen position of the end of a kind's barrel, for a building drawn at
 * (x, y) aiming at `angle`; null when the kind has no barrel. The barrel is
 * foreshortened vertically like the rest of the three-quarter view.
 */
export function muzzle(
  kind: EntityKind,
  x: number,
  y: number,
  angle: number,
): { x: number; y: number } | null {
  const presentation = PRESENTATION[kind];
  // A launcher that does not turn always fires from the same point.
  if (presentation.fixedMuzzle)
    return {
      x: x + presentation.fixedMuzzle.x,
      y: y + presentation.fixedMuzzle.y,
    };
  const barrel = presentation.barrel;
  if (!barrel) return null;
  return {
    x: x + Math.cos(angle) * barrel.length,
    y: y - barrel.pivotY + Math.sin(angle) * 0.6 * barrel.length,
  };
}

/** Extra screen pixels either side of a barrel that still count as a click on it. */
const BARREL_PICK_MARGIN = 3;

/**
 * True when a clicked point, in simulation units, lands on the barrel
 * `drawBarrel` draws for this building: within the outline's half width,
 * plus a small margin, of the line from the pivot to the muzzle. Like a
 * silhouette, it only decides that the building was hit; a closer unit
 * still wins the click.
 */
export function onBarrel(
  building: Pick<Entity, "kind" | "x" | "y" | "facing">,
  point: Point,
): boolean {
  const barrel = PRESENTATION[building.kind].barrel;
  if (
    !barrel ||
    barrel.baked ||
    DEFINITIONS[building.kind].behavior !== "defense"
  )
    return false;
  const x = building.x * scale,
    y = building.y * scale,
    pivotY = y - barrel.pivotY;
  const end = muzzle(building.kind, x, y, building.facing)!;
  const dx = end.x - x,
    dy = end.y - pivotY,
    px = point.x * scale - x,
    py = point.y * scale - pivotY;
  const along = Math.max(
    0,
    Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)),
  );
  return (
    Math.hypot(px - along * dx, py - along * dy) <=
    barrel.width / 2 + BARREL_PICK_MARGIN
  );
}

/** Fraction of the reload completed at `tick`; 1 when the next shot is ready. */
export function reloadProgress(building: Entity, tick: number): number {
  const weapon = DEFINITIONS[building.kind].weapon;
  if (!weapon || !building.weapon) return 1;
  return Math.min(
    1,
    Math.max(0, 1 - (building.weapon.nextAttack - tick) / weapon.cooldown),
  );
}

function drawReloadRing(
  g: Graphics,
  progress: number,
  x: number,
  y: number,
): void {
  const radius = 8;
  const ready = progress >= 1;
  g.lineStyle(3, 0x0a1715, 0.75);
  g.strokeCircle(x, y, radius);
  g.lineStyle(2, ready ? 0xd1e6a4 : 0xe8c46a, ready ? 0.95 : 0.85);
  g.beginPath();
  g.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  g.strokePath();
}

/** Construction progress beneath a building that is not yet active. */
export function drawConstruction(
  g: Graphics,
  building: Entity,
  x: number,
  y: number,
  total = DEFINITIONS[building.kind].buildTicks,
): void {
  if (!isBuilding(building) || building.construction <= 0) return;
  const progress = 1 - building.construction / total;
  const width = 34,
    barY = y + 24;
  g.fillStyle(0x0a1715, 0.9);
  g.fillRect(x - width / 2 - 1, barY - 1, width + 2, 5);
  g.fillStyle(0xe8c46a, 1);
  g.fillRect(x - width / 2, barY, width * progress, 3);
  // Scaffold corners mark an inactive site.
  g.lineStyle(1.5, 0xe8c46a, 0.8);
  const half = 22;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const cx = x + sx * half,
      cy = y + sy * half * 0.6;
    g.lineBetween(cx, cy, cx - sx * 7, cy);
    g.lineBetween(cx, cy, cx, cy - sy * 5);
  }
}

/**
 * Repair progress: a green bar and a small cross beside the building. A
 * Repair Depot (#747) shows the health of the vehicle inside the same way;
 * the enemy's view never carries that vehicle, so only its owner sees it.
 */
export function drawRepair(
  g: Graphics,
  building: Entity,
  x: number,
  y: number,
): void {
  const inside = building.repairBay;
  if (!building.repair && !inside) return;
  const progress = building.repair
    ? 1 - building.repair.remaining / REPAIR_TICKS
    : inside!.health / inside!.maxHealth;
  const width = 34,
    barY = y + 24;
  g.fillStyle(0x0a1715, 0.9);
  g.fillRect(x - width / 2 - 1, barY - 1, width + 2, 5);
  g.fillStyle(0x8fd68a, 1);
  g.fillRect(x - width / 2, barY, width * progress, 3);
  g.fillStyle(0x8fd68a, 1);
  g.fillRect(x + 20, y - 18, 8, 2);
  g.fillRect(x + 23, y - 21, 2, 8);
}
