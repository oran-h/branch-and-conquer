import type { EntityKind } from "@bac/shared";
import { drawShieldedSentinel } from "./units/shielded-sentinel";
import { drawSoldier } from "./units/soldier";
import { drawAircraft } from "./units/aircraft";
import { drawHarvester } from "./units/harvester";
import { drawAntiTankDrone } from "./units/anti-tank-drone";
import { drawTank } from "./units/tank";
import { drawHeadquarters } from "./units/headquarters";
import { drawTurret } from "./units/turret";
import { drawSniperTower } from "./units/sniper-tower";
import { drawMedic } from "./units/medic";
import { drawArtillery } from "./units/artillery";
import { drawRobotDog } from "./units/robot-dog";
import { drawBulldozer } from "./units/bulldozer";
import { drawRpgSoldier } from "./units/rpg-soldier";
import { drawGrenadier } from "./units/grenadier";
import { drawPort } from "./units/port";
import { drawGunboat } from "./units/gunboat";

interface EntityPresentation {
  draw(context: CanvasRenderingContext2D, accent: string): void;
  textureSize: number;
  displaySize: number;
  selectionRadius: number;
  hitRadius: number;
  symbol: string;
  /**
   * Gun drawn over a defensive building, aimed along its facing: the pivot
   * sits `pivotY` screen pixels above the building's position.
   */
  barrel?: { pivotY: number; length: number; width: number };
  /** Shows a ring around the barrel's pivot that fills until the next shot. */
  reloadRing?: boolean;
  /**
   * `heavy` shots draw a thicker tracer and play a lower sound; `grenade`
   * shots are lobbed and burst into a ring the size of the kind's blast;
   * `rocket` shots are drawn as a missile with a smoke trail.
   */
  tracer?: "light" | "heavy" | "artillery" | "rocket" | "grenade";
  /** Below one third of its health it is drawn scorched, burning and smoking. */
  damageMarks?: boolean;
  /**
   * Screen pixels at zoom 1 that the drawn body is lifted above the
   * simulation position, which stays on the ground under it (and under its
   * shadow). Clicks, box selection and shots use the lifted body.
   */
  altitude?: number;
  /** Its destruction leaves a rising plume of smoke (vehicles and buildings). */
  wreckSmoke?: boolean;
  /**
   * Drawn from the side, facing right: kept upright and mirrored to face west
   * instead of rotated by its facing (see `rendering/orientation.ts`).
   */
  sideView?: true;
}

/** How high an entity kind's body is drawn above its position, in screen pixels. */
export function altitudeOf(kind: EntityKind): number {
  return PRESENTATION[kind].altitude ?? 0;
}

export const PRESENTATION: Record<EntityKind, EntityPresentation> = {
  soldier: {
    draw: drawSoldier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "↗",
  },
  tank: {
    draw: drawTank,
    textureSize: 96,
    displaySize: 54,
    selectionRadius: 27,
    hitRadius: 700,
    symbol: "▣",
    tracer: "heavy",
    damageMarks: true,
    wreckSmoke: true,
  },
  "anti-tank-drone": {
    draw: drawAntiTankDrone,
    textureSize: 64,
    displaySize: 45,
    selectionRadius: 18,
    hitRadius: 550,
    symbol: "✦",
  },
  "shielded-sentinel": {
    draw: drawShieldedSentinel,
    textureSize: 64,
    displaySize: 52,
    selectionRadius: 21,
    hitRadius: 500,
    symbol: "◉",
  },
  aircraft: {
    draw: drawAircraft,
    textureSize: 64,
    displaySize: 56,
    selectionRadius: 20,
    hitRadius: 500,
    symbol: "△",
    altitude: 34,
  },
  artillery: {
    draw: drawArtillery,
    textureSize: 96,
    displaySize: 72,
    selectionRadius: 29,
    hitRadius: 750,
    symbol: "◉",
    tracer: "artillery",
    damageMarks: true,
    wreckSmoke: true,
    sideView: true,
  },
  "rpg-soldier": {
    draw: drawRpgSoldier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "➶",
    tracer: "rocket",
  },
  grenadier: {
    draw: drawGrenadier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "✸",
    tracer: "grenade",
    // A standing figure: kept upright and mirrored instead of rotated, so it
    // does not appear to lie down when it faces up, down or left.
    sideView: true,
  },
  medic: {
    draw: drawMedic,
    textureSize: 64,
    displaySize: 46,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "✚",
  },
  "robot-dog": {
    draw: drawRobotDog,
    textureSize: 64,
    displaySize: 46,
    selectionRadius: 18,
    hitRadius: 550,
    symbol: "◇",
  },
  harvester: {
    draw: drawHarvester,
    textureSize: 96,
    displaySize: 50,
    selectionRadius: 25,
    hitRadius: 650,
    symbol: "▱",
    damageMarks: true,
    wreckSmoke: true,
  },
  // Drawn from its baked sheet; the flat Harvester drawing is the fallback.
  "heavy-harvester": {
    draw: drawHarvester,
    textureSize: 96,
    displaySize: 60,
    selectionRadius: 30,
    hitRadius: 700,
    symbol: "▰",
    wreckSmoke: true,
  },
  bulldozer: {
    draw: drawBulldozer,
    textureSize: 96,
    displaySize: 54,
    selectionRadius: 26,
    hitRadius: 680,
    symbol: "⛨",
    wreckSmoke: true,
  },
  headquarters: {
    draw: drawHeadquarters,
    textureSize: 192,
    displaySize: 164,
    selectionRadius: 64,
    hitRadius: 1650,
    symbol: "⌖",
    damageMarks: true,
    wreckSmoke: true,
  },
  turret: {
    draw: drawTurret,
    textureSize: 96,
    displaySize: 54,
    selectionRadius: 24,
    hitRadius: 600,
    symbol: "◈",
    barrel: { pivotY: 10, length: 22, width: 6 },
    damageMarks: true,
    wreckSmoke: true,
  },
  "sniper-tower": {
    draw: drawSniperTower,
    textureSize: 128,
    displaySize: 64,
    selectionRadius: 24,
    hitRadius: 650,
    symbol: "⌾",
    barrel: { pivotY: 13, length: 30, width: 4 },
    reloadRing: true,
    tracer: "heavy",
    damageMarks: true,
    wreckSmoke: true,
  },
  port: {
    draw: drawPort,
    textureSize: 128,
    displaySize: 132,
    selectionRadius: 44,
    hitRadius: 1200,
    symbol: "⚓",
    wreckSmoke: true,
  },
  gunboat: {
    draw: drawGunboat,
    textureSize: 96,
    displaySize: 92,
    selectionRadius: 36,
    hitRadius: 900,
    symbol: "≋",
    tracer: "heavy",
    wreckSmoke: true,
    sideView: true,
  },
};
