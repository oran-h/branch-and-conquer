import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type Phaser from "phaser";
import { createGame, spawnEntity } from "@bac/simulation";
import { tileCenter } from "@bac/content";
import type { Entity, Point } from "@bac/shared";
import { pickAt } from "../../../apps/web/src/input/pick";
import { onBarrel } from "../../../apps/web/src/rendering/buildings";
import { PRESENTATION } from "../../../apps/web/src/art/presentation";
import {
  clickDistance,
  entitySheet,
  onSilhouette,
  sheetFrame,
} from "../../../apps/web/src/art/units3d";
import { WORLD_TO_SCREEN } from "../../../apps/web/src/rendering/metrics";

/** The committed blue Turret sheet's pixels (written unfiltered by the baker). */
function readSheet(path: string) {
  const file = readFileSync(new URL(path, import.meta.url));
  let width = 0,
    height = 0;
  const data: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at),
      type = file.toString("latin1", at + 4, at + 8),
      body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
    } else if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)),
    row = width * 4;
  const alpha = (x: number, y: number) => raw[y * (row + 1) + 1 + x * 4 + 3]!;
  return { width, height, alpha };
}

const SHEET = readSheet("../../../apps/web/src/art/units3d/turret-0.png");
const LAYOUT = entitySheet("turret")!;
const FRAME = LAYOUT.frame;
const SCALE = LAYOUT.displaySize / FRAME;
const ORIGIN_X = LAYOUT.origin.x * FRAME,
  ORIGIN_Y = LAYOUT.origin.y * FRAME;
const HIT = PRESENTATION.turret.hitRadius;

/**
 * Stands in for the Turret's Phaser image as EntityRenderer draws it at zoom
 * 1: positioned at the building, sized to `displaySize`, showing the frame
 * for its facing, with the sheet's real pixels behind `getPixelAlpha`.
 */
function drawnTurret(turret: Entity) {
  const frame = sheetFrame("turret", turret.facing);
  const x = turret.x * WORLD_TO_SCREEN,
    y = turret.y * WORLD_TO_SCREEN;
  return {
    width: FRAME,
    height: FRAME,
    displayOriginX: ORIGIN_X,
    displayOriginY: ORIGIN_Y,
    texture: { key: "turret-0" },
    frame: { name: frame },
    getWorldTransformMatrix: () => ({
      applyInverse: (px: number, py: number) => ({
        x: (px - x) / SCALE,
        y: (py - y) / SCALE,
      }),
    }),
    scene: {
      textures: {
        getPixelAlpha: (px: number, py: number) =>
          SHEET.alpha(frame * FRAME + px, py),
      },
    },
  } as unknown as Phaser.GameObjects.Image;
}

/** A lone blue Turret facing `facing`. */
function lone(facing: number) {
  const state = createGame();
  state.entities = [];
  const turret = spawnEntity(state, "turret", 0, tileCenter(10, 13));
  turret.facing = facing;
  return { state, turret, sprite: drawnTurret(turret) };
}

/** The simulation point under the centre of frame pixel (px, py). */
function pixelPoint(turret: Entity, px: number, py: number): Point {
  return {
    x: turret.x + ((px + 0.5 - ORIGIN_X) * SCALE) / WORLD_TO_SCREEN,
    y: turret.y + ((py + 0.5 - ORIGIN_Y) * SCALE) / WORLD_TO_SCREEN,
  };
}

/** Frame pixels outside the hit radius, split into visible and clear ones. */
function outerPixels(turret: Entity) {
  const frame = sheetFrame("turret", turret.facing);
  const visible: Point[] = [],
    clear: Point[] = [];
  for (let py = 0; py < FRAME; py++)
    for (let px = 0; px < FRAME; px++) {
      const point = pixelPoint(turret, px, py);
      if (clickDistance(turret, point) <= HIT * 1.05) continue;
      const a = SHEET.alpha(frame * FRAME + px, py);
      if (a > 200) visible.push(point);
      else if (a === 0) clear.push(point);
    }
  return { visible, clear };
}

const pick = (
  entities: Entity[],
  point: Point,
  sprites: Map<number, Phaser.GameObjects.Image>,
) =>
  pickAt(entities, point, (e) =>
    onSilhouette(e.kind, sprites.get(e.id), point),
  );

/** All 16 baked headings. */
const HEADINGS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

describe("clicking the baked Turret's visible gun (#414 review)", () => {
  it("draws the sheet this test reads", () => {
    expect(SHEET.width).toBe(FRAME * 16);
    expect(SHEET.height).toBe(FRAME);
  });

  it.each(HEADINGS)(
    "selects the Turret on every opaque pixel past its hit radius, heading %s",
    (facing) => {
      const { state, turret, sprite } = lone(facing);
      const { visible } = outerPixels(turret);
      // The gun reaches past the radius at every heading the review tested.
      expect(visible.length).toBeGreaterThan(0);
      const sprites = new Map([[turret.id, sprite]]);
      for (const point of visible) {
        // Neither the radius nor the old flat-barrel picker covers it.
        expect(onBarrel(turret, point)).toBe(false);
        expect(pick(state.entities, point, sprites)?.id).toBe(turret.id);
      }
    },
  );

  it("covers the reviewed pixel, which the hit radius alone missed", () => {
    // The review's measured opaque pixel: frame (98, 48), about 34.5 px right
    // of and 17.5 px above the ground origin at 100% zoom.
    const facing = HEADINGS.find(
      (f) => SHEET.alpha(sheetFrame("turret", f) * FRAME + 98, 48) > 128,
    );
    expect(facing).toBeDefined();
    const { state, turret, sprite } = lone(facing!);
    const point = pixelPoint(turret, 98, 48);
    expect(clickDistance(turret, point)).toBeGreaterThan(HIT);
    // Without the sprite test the click clears the selection, as reviewed.
    expect(pickAt(state.entities, point)).toBeUndefined();
    expect(
      pick(state.entities, point, new Map([[turret.id, sprite]]))?.id,
    ).toBe(turret.id);
  });

  it.each(HEADINGS)(
    "still misses on clear ground around it, heading %s",
    (facing) => {
      const { state, turret, sprite } = lone(facing);
      const sprites = new Map([[turret.id, sprite]]);
      for (const point of outerPixels(turret).clear)
        expect(pick(state.entities, point, sprites)).toBeUndefined();
    },
  );

  it("lets a closer unit win a click on the gun", () => {
    const { state, turret, sprite } = lone(0);
    const point = outerPixels(turret).visible[0]!;
    const sentinel = spawnEntity(state, "soldier", 0, {
      x: Math.round(point.x),
      y: Math.round(point.y + 150),
    });
    expect(clickDistance(sentinel, point)).toBeLessThan(
      clickDistance(turret, point),
    );
    expect(
      pick(state.entities, point, new Map([[turret.id, sprite]]))?.id,
    ).toBe(sentinel.id);
  });

  it("keeps the simulation's hit radius and the drawn barrel's picker off", () => {
    expect(PRESENTATION.turret.hitRadius).toBe(600);
    expect(PRESENTATION.turret.barrel?.baked).toBe(true);
  });
});
