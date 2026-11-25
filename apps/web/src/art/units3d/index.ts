import type Phaser from "phaser";
import type { EntityKind, PlayerId, Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "../../rendering/metrics";
import { altitudeOf } from "../presentation";
import { DIRECTIONS, directionFrame } from "./direction";
import harvester0 from "./harvester-0.png";
import harvester1 from "./harvester-1.png";
import heavyHarvester0 from "./heavy-harvester-0.png";
import heavyHarvester1 from "./heavy-harvester-1.png";
import headquarters0 from "./headquarters-0.png";
import headquarters1 from "./headquarters-1.png";
import soldier0 from "./soldier-0.png";
import soldier1 from "./soldier-1.png";
import drone0 from "./anti-tank-drone-0.png";
import drone1 from "./anti-tank-drone-1.png";
import tank0 from "./tank-0.png";
import helicopter0 from "./attack-helicopter-0.png";
import helicopter1 from "./attack-helicopter-1.png";
import tank1 from "./tank-1.png";
import medic0 from "./medic-0.png";
import medic1 from "./medic-1.png";
import rpgSoldier0 from "./rpg-soldier-0.png";
import rpgSoldier1 from "./rpg-soldier-1.png";
import grenadier0 from "./grenadier-0.png";
import grenadier1 from "./grenadier-1.png";
import gunboat0 from "./gunboat-0.png";
import gunboat1 from "./gunboat-1.png";
import port0 from "./port-0.png";
import port1 from "./port-1.png";
import terrain from "./terrain.png";
import mossRocks from "./moss-rocks.png";
import graniteRocks from "./granite-rocks.png";
import pines from "./pines.png";
import crystals from "./crystals.png";
import strikeDrone0 from "./drone-0.png";
import strikeDrone1 from "./drone-1.png";
import recon0 from "./recon-0.png";
import recon1 from "./recon-1.png";
import bulldozer0 from "./bulldozer-0.png";
import bulldozer1 from "./bulldozer-1.png";
import shieldedSentinel0 from "./shielded-sentinel-0.png";
import shieldedSentinel1 from "./shielded-sentinel-1.png";
import turret0 from "./turret-0.png";
import turret1 from "./turret-1.png";
import sniperTower0 from "./sniper-tower-0.png";
import sniperTower1 from "./sniper-tower-1.png";

/**
 * Pre-rendered 3D sprites. Sheets are baked offline by tools/sprite-baker from
 * glTF models. Each team has a sheet. Row zero holds the default headings,
 * clockwise from the right. Sentinel run poses occupy the following rows.
 */
export { DIRECTIONS, directionFrame };

interface EntitySheet {
  urls: Record<PlayerId, string>;
  /** Size of one frame in the sheet, in pixels. */
  frame: number;
  /** True when the sheet has one frame per direction; false for one frame. */
  directional: boolean;
  /**
   * True for a standing figure whose position is at its feet; false for a
   * vehicle or building whose position is the middle of its footprint.
   */
  standing: boolean;
  /** Size of one frame on screen at zoom 1. */
  displaySize: number;
  /** Where the entity's position is inside a frame (from the baker's output). */
  origin: { x: number; y: number };
  /** Height on screen above the position, for the health bar. */
  height: number;
  /**
   * True when a click anywhere on the sprite's visible pixels selects or
   * targets the entity, in addition to its hit radius around the position.
   * Used for a building or vehicle whose drawing rises far above its position.
   */
  silhouette?: boolean;
}

const SHEETS: Partial<Record<EntityKind, EntitySheet>> = {
  "anti-tank-drone": {
    urls: { 0: drone0, 1: drone1 },
    frame: 64,
    directional: true,
    standing: false,
    displaySize: 60,
    origin: { x: 0.5, y: 0.5 },
    height: 19,
    silhouette: true,
  },
  soldier: {
    urls: { 0: soldier0, 1: soldier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 84,
    origin: { x: 0.5, y: 0.746 },
    height: 44,
  },
  tank: {
    urls: { 0: tank0, 1: tank1 },
    frame: 160,
    directional: true,
    standing: false,
    displaySize: 152,
    origin: { x: 0.5, y: 0.571 },
    height: 44,
    silhouette: true,
  },
  // The Attack Helicopter (#328), sized like the Tank. The game lifts it to
  // its flying height and draws its main rotor and shadow (rendering/helicopter.ts).
  aircraft: {
    urls: { 0: helicopter0, 1: helicopter1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.619 },
    height: 22,
    silhouette: true,
  },
  "shielded-sentinel": {
    urls: { 0: shieldedSentinel0, 1: shieldedSentinel1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 80,
    origin: { x: 0.5, y: 0.699 },
    height: 37,
  },
  turret: {
    urls: { 0: turret0, 1: turret1 },
    frame: 112,
    directional: true,
    standing: false,
    displaySize: 92,
    origin: { x: 0.5, y: 0.619 },
    height: 30,
    // The baked gun reaches past the hit radius, so clicks on it use the
    // sprite's visible pixels (the drawn barrel's picker is off for it).
    silhouette: true,
  },
  "sniper-tower": {
    urls: { 0: sniperTower0, 1: sniperTower1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 120,
    origin: { x: 0.5, y: 0.726 },
    height: 84,
    // The tower rises far above the hit radius, so clicks on it use the sprite.
    silhouette: true,
  },
  // A tracked dozer with a front blade, built in code (#412).
  bulldozer: {
    urls: { 0: bulldozer0, 1: bulldozer1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.6 },
    height: 30,
    silhouette: true,
  },
  medic: {
    urls: { 0: medic0, 1: medic1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 80,
    origin: { x: 0.5, y: 0.699 },
    height: 37,
  },
  // The Sentinel's model carrying the rocket launcher; same camera and pose.
  "rpg-soldier": {
    urls: { 0: rpgSoldier0, 1: rpgSoldier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 80,
    origin: { x: 0.5, y: 0.699 },
    height: 37,
  },
  // The Sentinel's model as a broader Grenadier holding a grenade launcher in
  // both hands (#192): a larger frame at the Sentinel's pixel density, so the
  // launcher fits in every direction.
  grenadier: {
    urls: { 0: grenadier0, 1: grenadier1 },
    frame: 136,
    directional: true,
    standing: true,
    displaySize: 113,
    origin: { x: 0.5, y: 0.641 },
    height: 37,
  },
  harvester: {
    urls: { 0: harvester0, 1: harvester1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 132,
    origin: { x: 0.5, y: 0.588 },
    height: 38,
    silhouette: true,
  },
  // A ship is drawn from 16 headings and sits on the water at its position.
  gunboat: {
    urls: { 0: gunboat0, 1: gunboat1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 104,
    origin: { x: 0.5, y: 0.592 },
    height: 30,
  },
  port: {
    urls: { 0: port0, 1: port1 },
    frame: 256,
    directional: false,
    standing: false,
    displaySize: 176,
    origin: { x: 0.5, y: 0.659 },
    height: 80,
    // The crane rises well above the position, so clicks on it use the sprite.
    silhouette: true,
  },
  "heavy-harvester": {
    urls: { 0: heavyHarvester0, 1: heavyHarvester1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 100,
    origin: { x: 0.5, y: 0.619 },
    height: 36,
  },
  headquarters: {
    urls: { 0: headquarters0, 1: headquarters1 },
    frame: 368,
    directional: false,
    standing: false,
    displaySize: 218,
    origin: { x: 0.5, y: 0.642 },
    height: 94,
    silhouette: true,
  },
};

export function entitySheet(kind: EntityKind): EntitySheet | undefined {
  return SHEETS[kind];
}

export const sheetTexture = (kind: EntityKind, owner: PlayerId): string =>
  `${kind}-3d-${owner}`;

/** Frame of an entity's sheet that shows it facing a simulation angle. */
export function sheetFrame(kind: EntityKind, facing: number): number {
  return SHEETS[kind]?.directional ? directionFrame(facing) : 0;
}

export const ROCK_SHEET = {
  texture: "moss-rocks",
  frame: 256,
  origin: { x: 0.5, y: 0.619 },
  frames: [0, 1, 2, 3, 4, 5],
} as const;

export const GRANITE_SHEET = {
  texture: "granite-rocks",
  frame: 256,
  origin: { x: 0.5, y: 0.554 },
  frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  hero: [0, 1, 2, 3],
  medium: [4, 5, 6, 7],
  boulder: [8, 9, 10, 11],
} as const;

export const PINE_SHEET = {
  texture: "verdant-pines",
  frame: 256,
  origin: { x: 0.5, y: 0.714 },
  trees: [0, 1, 2, 3, 4, 5],
  scrubs: [6, 7],
} as const;

export const CRYSTAL_SHEET = {
  texture: "pbr-crystals",
  frame: 160,
  displaySize: 108,
  origin: { x: 0.5, y: 0.635 },
  active: [0, 1, 2, 3],
  depletedOffset: 4,
} as const;

/**
 * The original terrain sheet supplies crystals. `frames` lists each group, and
 * `origin` is the middle of an object's base inside a frame. Each crystal
 * frame has an exhausted version `depletedOffset` frames later, drawn when its
 * deposit is empty. It is a separate baked image rather than a runtime tint,
 * so the exhausted look comes from the same reproducible bake as the rest.
 */
export const TERRAIN_SHEET = {
  texture: "terrain-3d",
  frame: 96,
  displaySize: 84,
  origin: { x: 0.5, y: 0.619 },
  frames: {
    rocks: [0, 1, 2, 3],
    largeCrystals: [4, 5],
    smallCrystals: [6, 7],
  },
  depletedOffset: 4,
} as const;

/**
 * The strike drone (#159), baked from a model built in code
 * (tools/sprite-baker/procedural.js). Not an entity: drawn while in flight.
 */
export const DRONE_SHEET = {
  urls: { 0: strikeDrone0, 1: strikeDrone1 } as Record<PlayerId, string>,
  texture: (owner: PlayerId) => `drone-3d-${owner}`,
  frame: 64,
  displaySize: 58,
  origin: { x: 0.5, y: 0.569 },
} as const;

/** The recon quadcopter (#370): 16 headings per team, like the strike drone. */
export const RECON_SHEET = {
  urls: { 0: recon0, 1: recon1 } as Record<PlayerId, string>,
  texture: (owner: PlayerId) => `recon-3d-${owner}`,
  frame: 72,
  displaySize: 78,
  origin: { x: 0.5, y: 0.569 },
} as const;

export function preloadSheets(scene: Phaser.Scene): void {
  for (const owner of [0, 1] as const)
    scene.load.spritesheet(
      RECON_SHEET.texture(owner),
      RECON_SHEET.urls[owner],
      { frameWidth: RECON_SHEET.frame, frameHeight: RECON_SHEET.frame },
    );
  for (const owner of [0, 1] as const)
    scene.load.spritesheet(
      DRONE_SHEET.texture(owner),
      DRONE_SHEET.urls[owner],
      {
        frameWidth: DRONE_SHEET.frame,
        frameHeight: DRONE_SHEET.frame,
      },
    );
  for (const [kind, sheet] of Object.entries(SHEETS))
    for (const owner of [0, 1] as const)
      scene.load.spritesheet(
        sheetTexture(kind as EntityKind, owner),
        sheet.urls[owner],
        { frameWidth: sheet.frame, frameHeight: sheet.frame },
      );
  scene.load.spritesheet(ROCK_SHEET.texture, mossRocks, {
    frameWidth: ROCK_SHEET.frame,
    frameHeight: ROCK_SHEET.frame,
  });
  scene.load.spritesheet(GRANITE_SHEET.texture, graniteRocks, {
    frameWidth: GRANITE_SHEET.frame,
    frameHeight: GRANITE_SHEET.frame,
  });
  scene.load.spritesheet(PINE_SHEET.texture, pines, {
    frameWidth: PINE_SHEET.frame,
    frameHeight: PINE_SHEET.frame,
  });
  scene.load.spritesheet(CRYSTAL_SHEET.texture, crystals, {
    frameWidth: CRYSTAL_SHEET.frame,
    frameHeight: CRYSTAL_SHEET.frame,
  });
  scene.load.spritesheet(TERRAIN_SHEET.texture, terrain, {
    frameWidth: TERRAIN_SHEET.frame,
    frameHeight: TERRAIN_SHEET.frame,
  });
}

/** Share of a figure's height, from the feet up, that counts as its body. */
const BODY_SHARE = 0.7;

/**
 * Distance in simulation units from a clicked point to an entity. A standing
 * figure's position is at its feet and its body rises above them on screen, so
 * it is measured to the line from its feet to its chest. A click on the body
 * is then closer to that figure than to the feet of one standing behind it.
 */
export function clickDistance(
  entity: Point & { kind: EntityKind },
  point: Point,
): number {
  // A flyer's body is drawn above its position: measure to the body.
  const lift = altitudeOf(entity.kind) / WORLD_TO_SCREEN;
  if (lift > 0)
    return Math.hypot(point.x - entity.x, point.y - (entity.y - lift));
  const sheet = SHEETS[entity.kind];
  const body = sheet?.standing
    ? (sheet.height * BODY_SHARE) / WORLD_TO_SCREEN
    : 0;
  const above = Math.max(0, Math.min(body, entity.y - point.y));
  return Math.hypot(point.x - entity.x, point.y - (entity.y - above));
}

/**
 * Test the pixels of the image as it was last drawn, including its facing,
 * in-between position, altitude and bank. The pointer is in simulation units.
 */
export function onSilhouette(
  kind: EntityKind,
  sprite: Phaser.GameObjects.Image | undefined,
  point: Point,
): boolean {
  if (!sprite || !SHEETS[kind]?.silhouette) return false;
  const local = sprite
    .getWorldTransformMatrix()
    .applyInverse(point.x * WORLD_TO_SCREEN, point.y * WORLD_TO_SCREEN);
  const x = Math.floor(local.x + sprite.displayOriginX),
    y = Math.floor(local.y + sprite.displayOriginY);
  if (x < 0 || y < 0 || x >= sprite.width || y >= sprite.height) return false;
  const alpha = sprite.scene.textures.getPixelAlpha(
    x,
    y,
    sprite.texture.key,
    sprite.frame.name,
  );
  return (alpha ?? 0) > 128;
}

/** A rectangle of a source image to show as a portrait. */
export interface PortraitRegion {
  image: HTMLImageElement | HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The frame of `kind`'s baked sheet that faces the viewer, if it has one:
 * frame 4 of a directional sheet (facing down the screen), or the single
 * frame of a building's sheet, at that sheet's own frame size.
 */
export function portraitFrame(
  scene: Phaser.Scene,
  kind: EntityKind,
  owner: PlayerId,
): PortraitRegion | undefined {
  const sheet = SHEETS[kind],
    key = sheetTexture(kind, owner);
  if (!sheet || !scene.textures?.exists(key)) return undefined;
  const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  const size = sheet.frame;
  return {
    image,
    x: (sheet.directional ? 4 : 0) * size,
    y: 0,
    width: size,
    height: size,
  };
}
