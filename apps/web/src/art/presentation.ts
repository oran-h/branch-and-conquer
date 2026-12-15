import { drawFlameTrooper } from "./units/flame-trooper";
import type { EntityKind } from "@bac/shared";
import { drawTunnelEntrance } from "./units/tunnel-entrance";
import { drawShieldedSentinel } from "./units/shielded-sentinel";
import { drawSoldier } from "./units/soldier";
import { drawScout } from "./units/scout";
import { drawAircraft } from "./units/aircraft";
import { drawUav } from "./units/uav";
import { drawAttackJeep } from "./units/attack-jeep";
import { drawTroopTransport } from "./units/troop-transport";
import { drawHarvester } from "./units/harvester";
import { drawAntiTankDrone } from "./units/anti-tank-drone";
import { drawTank } from "./units/tank";
import { drawHeadquarters } from "./units/headquarters";
import { drawTurret } from "./units/turret";
import { drawSniperTower } from "./units/sniper-tower";
import { drawWall } from "./units/wall";
import { drawRefinery } from "./units/refinery";
import { drawObservationTower } from "./units/observation-tower";
import { drawRepairDepot } from "./units/repair-depot";
import { drawCrystalExtractor } from "./units/crystal-extractor";
import { drawMedic } from "./units/medic";
import { drawArtillery } from "./units/artillery";
import { drawStormBeacon } from "./units/storm-beacon";
import { drawBulldozer } from "./units/bulldozer";
import { drawRpgSoldier } from "./units/rpg-soldier";
import { drawAttackDog } from "./units/attack-dog";
import { drawThief } from "./units/thief";
import { drawFlakTruck } from "./units/flak-truck";
import {
  drawIronDome,
  IRON_DOME_MUZZLE,
  IRON_DOME_TEXTURE_SIZE,
} from "./units/iron-dome";
import { drawPort } from "./units/port";
import { drawGunboat } from "./units/gunboat";
import { drawJetSki, drawWarship } from "./units/naval";

export const IRON_DOME_DISPLAY_SIZE = 64;
/** Screen pixels from a centered sprite's position to a point in its texture. */
export function spriteOffset(
  point: { x: number; y: number },
  textureSize: number,
  displaySize: number,
): { x: number; y: number } {
  const scale = displaySize / textureSize;
  return {
    x: (point.x - textureSize / 2) * scale,
    y: (point.y - textureSize / 2) * scale,
  };
}

interface EntityPresentation {
  draw(context: CanvasRenderingContext2D, accent: string): void;
  textureSize: number;
  displaySize: number;
  selectionRadius: number;
  hitRadius: number;
  symbol: string;
  /**
   * Gun drawn over a defensive building, aimed along its facing: the pivot
   * sits `pivotY` screen pixels above the building's position. `baked` means
   * the 3D sprite already shows the gun turning, so only the muzzle is used.
   */
  barrel?: { pivotY: number; length: number; width: number; baked?: boolean };
  /**
   * Where shots and interceptors leave a defensive building whose launcher
   * does not turn (no `barrel`): screen pixels from the building's position.
   */
  fixedMuzzle?: { x: number; y: number };
  /** Shows a ring around the barrel's pivot that fills until the next shot. */
  reloadRing?: boolean;
  /**
   * `heavy` shots draw a thicker tracer and play a lower sound; `grenade`
   * shots are lobbed and burst into a ring the size of the kind's blast;
   * `rocket` shots are drawn as a missile with a smoke trail, flying from the
   * soldier's launcher; `salvo` shots are the Attack Helicopter's pair of
   * pod rockets, which burst on impact.
   */
  tracer?: "light" | "heavy" | "artillery" | "rocket" | "salvo" | "grenade";
  /** Below one third of its health it is drawn scorched, burning and smoking. */
  damageMarks?: boolean;
  /**
   * A rapid-fire weapon plays its shot sound on only one shot in this many
   * (see `rendering/burst-sound.ts`), so a burst does not become a drone.
   */
  soundEvery?: number;
  /**
   * A rapid-fire rifle draws each shot as a short tracer dash that runs to
   * the target over the shot's first ticks, instead of a line that lingers,
   * so consecutive shots read as a stream of rounds rather than one beam.
   */
  rapidFire?: boolean;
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
  "tunnel-entrance": {
    draw: drawTunnelEntrance,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 22,
    hitRadius: 600,
    symbol: "↔",
  },
  soldier: {
    draw: drawSoldier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "↗",
  },
  scout: {
    draw: drawScout,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "⌖",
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
    textureSize: 96,
    displaySize: 84,
    selectionRadius: 26,
    hitRadius: 600,
    symbol: "△",
    altitude: 38,
    tracer: "salvo",
    damageMarks: true,
  },
  // High above the helicopter layer (#589).
  uav: {
    draw: drawUav,
    textureSize: 96,
    displaySize: 72,
    selectionRadius: 24,
    hitRadius: 600,
    symbol: "✈",
    altitude: 64,
    tracer: "rocket",
    damageMarks: true,
  },
  "troop-transport": {
    draw: drawTroopTransport,
    textureSize: 96,
    displaySize: 64,
    selectionRadius: 24,
    hitRadius: 550,
    symbol: "▣",
  },
  "attack-jeep": {
    draw: drawAttackJeep,
    textureSize: 96,
    displaySize: 64,
    selectionRadius: 24,
    hitRadius: 550,
    symbol: "▣",
    tracer: "light",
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
  "attack-dog": {
    draw: drawAttackDog,
    textureSize: 64,
    displaySize: 44,
    selectionRadius: 17,
    hitRadius: 450,
    symbol: "◗",
  },
  // The Engineer (#142): drawn from its baked sheet, the Sentinel drawing
  // is the fallback.
  engineer: {
    draw: drawSoldier,
    textureSize: 64,
    displaySize: 44,
    selectionRadius: 21,
    hitRadius: 600,
    symbol: "⚒",
  },
  // The Thief (#830): a hooded infiltrator with a loot sack.
  thief: {
    draw: drawThief,
    textureSize: 64,
    displaySize: 44,
    selectionRadius: 21,
    hitRadius: 600,
    symbol: "$",
  },
  // Drawn from its baked sheet; the Sentinel drawing is the fallback.
  "machine-gunner": {
    draw: drawSoldier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 23,
    hitRadius: 600,
    symbol: "≡",
    soundEvery: 3,
    rapidFire: true,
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
  "cryo-trooper": {
    draw: (c, accent) => {
      drawSoldier(c, accent, false);
      c.fillStyle = "#26475d";
      c.fillRect(11, 20, 13, 19);
      c.fillStyle = "#70e3ff";
      c.fillRect(13, 22, 6, 15);
      c.fillRect(39, 26, 18, 7);
      c.fillStyle = "#e9fbff";
      c.fillRect(52, 27, 6, 4);
    },
    textureSize: 64,
    displaySize: 52,
    selectionRadius: 21,
    hitRadius: 525,
    symbol: "❄",
  },
  "flame-trooper": {
    // Drawn from its baked sheet (units3d, #749); this flat figure is only
    // the fallback texture.
    draw: drawFlameTrooper,
    textureSize: 64,
    displaySize: 58,
    selectionRadius: 23,
    hitRadius: 580,
    symbol: "♨",
  },
  grenadier: {
    // Drawn from its baked sheet (units3d); this flat figure is only the
    // fallback texture, like the Sentinel's.
    draw: drawSoldier,
    textureSize: 64,
    displaySize: 48,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "✸",
    tracer: "grenade",
  },
  "flak-truck": {
    draw: drawFlakTruck,
    textureSize: 96,
    displaySize: 52,
    selectionRadius: 24,
    hitRadius: 650,
    symbol: "◬",
    tracer: "light",
    damageMarks: true,
    wreckSmoke: true,
  },
  medic: {
    draw: drawMedic,
    textureSize: 64,
    displaySize: 46,
    selectionRadius: 19,
    hitRadius: 500,
    symbol: "✚",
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
  "pontoon-bridgelayer": {
    draw: drawBulldozer,
    textureSize: 96,
    displaySize: 56,
    selectionRadius: 26,
    hitRadius: 680,
    symbol: "⊞",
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
  "observation-tower": {
    draw: drawObservationTower,
    textureSize: 96,
    displaySize: 70,
    selectionRadius: 24,
    hitRadius: 600,
    symbol: "◉",
  },
  "crystal-extractor": {
    draw: drawCrystalExtractor,
    textureSize: 96,
    displaySize: 62,
    selectionRadius: 26,
    hitRadius: 650,
    symbol: "⛏",
  },
  refinery: {
    draw: drawRefinery,
    textureSize: 96,
    displaySize: 62,
    selectionRadius: 26,
    hitRadius: 650,
    symbol: "◆",
  },
  "repair-depot": {
    draw: drawRepairDepot,
    textureSize: 96,
    displaySize: 136,
    selectionRadius: 52,
    hitRadius: 1350,
    symbol: "⚒",
    damageMarks: true,
  },
  turret: {
    draw: drawTurret,
    textureSize: 96,
    displaySize: 54,
    selectionRadius: 24,
    hitRadius: 600,
    symbol: "◈",
    // Muzzle height of the baked 16-direction 3D PBR turret's twin gun.
    barrel: { pivotY: 22, length: 24, width: 6, baked: true },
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
    barrel: { pivotY: 56, length: 32, width: 4 },
    reloadRing: true,
    tracer: "heavy",
    damageMarks: true,
    wreckSmoke: true,
  },
  "storm-beacon": {
    draw: drawStormBeacon,
    textureSize: 160,
    displaySize: 136,
    selectionRadius: 52,
    hitRadius: 1350,
    symbol: "ϟ",
    wreckSmoke: true,
  },
  wall: {
    draw: drawWall,
    textureSize: 64,
    displaySize: 44,
    selectionRadius: 20,
    hitRadius: 500,
    symbol: "▰",
    damageMarks: true,
  },
  "iron-dome": {
    draw: drawIronDome,
    textureSize: IRON_DOME_TEXTURE_SIZE,
    displaySize: IRON_DOME_DISPLAY_SIZE,
    selectionRadius: 26,
    hitRadius: 700,
    symbol: "◬",
    fixedMuzzle: spriteOffset(
      IRON_DOME_MUZZLE,
      IRON_DOME_TEXTURE_SIZE,
      IRON_DOME_DISPLAY_SIZE,
    ),
    wreckSmoke: true,
  },
  port: {
    draw: drawPort,
    textureSize: 128,
    displaySize: 132,
    selectionRadius: 44,
    hitRadius: 1200,
    symbol: "⚓",
    damageMarks: true,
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
    damageMarks: true,
    wreckSmoke: true,
    sideView: true,
  },
  "jet-ski": {
    draw: drawJetSki,
    textureSize: 96,
    displaySize: 74,
    selectionRadius: 24,
    hitRadius: 650,
    symbol: "≋",
    tracer: "light",
    damageMarks: true,
    wreckSmoke: true,
    sideView: true,
  },
  warship: {
    draw: drawWarship,
    textureSize: 96,
    displaySize: 148,
    selectionRadius: 48,
    hitRadius: 1200,
    symbol: "≋",
    tracer: "heavy",
    damageMarks: true,
    wreckSmoke: true,
    sideView: true,
  },
};
