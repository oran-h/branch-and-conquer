import type Phaser from "phaser";
import type { EntityKind, PlayerId, Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "../../rendering/metrics";
import { DIRECTIONS, directionFrame } from "./direction";
import harvester0 from "./harvester-0.png";
import harvester1 from "./harvester-1.png";
import headquarters0 from "./headquarters-0.png";
import headquarters1 from "./headquarters-1.png";
import soldier0 from "./soldier-0.png";
import soldier1 from "./soldier-1.png";
import tank0 from "./tank-0.png";
import tank1 from "./tank-1.png";
import medic0 from "./medic-0.png";
import medic1 from "./medic-1.png";
import terrain from "./terrain.png";
import mossRocks from "./moss-rocks.png";

/**
 * Pre-rendered 3D sprites. Sheets are baked offline by tools/sprite-baker from
 * glTF models. A unit sheet has one row of frames per team, frame 0 facing
 * right and turning clockwise on screen. See tools/sprite-baker/README.md.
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
  soldier: {
    urls: { 0: soldier0, 1: soldier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 80,
    origin: { x: 0.5, y: 0.699 },
    height: 37,
  },
  tank: {
    urls: { 0: tank0, 1: tank1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.619 },
    height: 32,
    // The hull and turret rise about 35 pixels above the position at zoom 1,
    // beyond the 700-unit hit radius, so clicks on them use the sprite.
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
  harvester: {
    urls: { 0: harvester0, 1: harvester1 },
    frame: 80,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.619 },
    height: 30,
  },
  headquarters: {
    urls: { 0: headquarters0, 1: headquarters1 },
    frame: 256,
    directional: false,
    standing: false,
    displaySize: 236,
    // A little above the baker's origin, so the walls sit on the base pad.
    origin: { x: 0.5, y: 0.64 },
    height: 124,
    // The tank on top rises about 136 pixels above the position at zoom 1,
    // twice the hit radius, so clicks on it are tested against the sprite.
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
    largeCrystals: [4, 5],
    smallCrystals: [6, 7],
  },
  depletedOffset: 4,
} as const;

export function preloadSheets(scene: Phaser.Scene): void {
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
  const sheet = SHEETS[entity.kind];
  const body = sheet?.standing
    ? (sheet.height * BODY_SHARE) / WORLD_TO_SCREEN
    : 0;
  const above = Math.max(0, Math.min(body, entity.y - point.y));
  return Math.hypot(point.x - entity.x, point.y - (entity.y - above));
}

/**
 * True when a clicked point lands on a visible pixel of an entity's drawn
 * sprite, for sheets marked `silhouette`. The point and the entity are in
 * simulation units; the test is independent of the camera zoom.
 */
export function onSilhouette(
  scene: Phaser.Scene,
  entity: Point & { kind: EntityKind; owner: PlayerId; facing: number },
  point: Point,
): boolean {
  const sheet = SHEETS[entity.kind],
    key = sheetTexture(entity.kind, entity.owner);
  if (!sheet?.silhouette || !scene.textures.exists(key)) return false;
  const pixels = sheet.frame / sheet.displaySize;
  const x = Math.floor(
      sheet.origin.x * sheet.frame +
        (point.x - entity.x) * WORLD_TO_SCREEN * pixels,
    ),
    y = Math.floor(
      sheet.origin.y * sheet.frame +
        (point.y - entity.y) * WORLD_TO_SCREEN * pixels,
    );
  if (x < 0 || y < 0 || x >= sheet.frame || y >= sheet.frame) return false;
  const alpha = scene.textures.getPixelAlpha(
    x,
    y,
    key,
    sheetFrame(entity.kind, entity.facing),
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
