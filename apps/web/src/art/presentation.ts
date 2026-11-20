import type { EntityKind } from "@bac/shared";
import { drawShieldedSentinel } from "./units/shielded-sentinel";
import { drawSoldier } from "./units/soldier";
import { drawHarvester } from "./units/harvester";
import { drawAntiTankDrone } from "./units/anti-tank-drone";
import { drawTank } from "./units/tank";
import { drawHeadquarters } from "./units/headquarters";
import { drawTurret } from "./units/turret";
import { drawSniperTower } from "./units/sniper-tower";
import { drawMedic } from "./units/medic";
import { drawArtillery } from "./units/artillery";
import { drawRobotDog } from "./units/robot-dog";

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
  /** `heavy` shots draw a thicker tracer and play a lower sound. */
  tracer?: "light" | "heavy" | "artillery";
  /** Its destruction leaves a rising plume of smoke (vehicles and buildings). */
  wreckSmoke?: boolean;
  /**
   * Drawn from the side, facing right: kept upright and mirrored to face west
   * instead of rotated by its facing (see `rendering/orientation.ts`).
   */
  sideView?: true;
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
  artillery: {
    draw: drawArtillery,
    textureSize: 96,
    displaySize: 72,
    selectionRadius: 29,
    hitRadius: 750,
    symbol: "◉",
    tracer: "artillery",
    wreckSmoke: true,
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
    wreckSmoke: true,
  },
  headquarters: {
    draw: drawHeadquarters,
    textureSize: 192,
    displaySize: 164,
    selectionRadius: 64,
    hitRadius: 1650,
    symbol: "⌖",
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
    wreckSmoke: true,
  },
};
