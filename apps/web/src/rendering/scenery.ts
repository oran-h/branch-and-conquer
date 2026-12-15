import type Phaser from "phaser";
import type { Battlefield, GameState } from "@bac/shared";
import { entitySheet, sheetFrame, sheetTexture } from "../art/units3d";
import { TILE_PIXELS } from "./metrics";
import { PLUME_TICKS, PUFF_TICKS, type SmokeSource } from "./smoke";

/**
 * Battlefield scenery (issue #315): a few craters and burnt-out tank wrecks
 * from earlier fighting. Presentation only: they are not entities, so they
 * cannot be selected or targeted, never block movement or building, and the
 * simulation never sees them. They are drawn on the ground layer, under
 * units, crystals, markers and selection.
 */
export type SceneryKind = "crater" | "wreck";

export interface SceneryPiece {
  kind: SceneryKind;
  tileX: number;
  tileY: number;
  /** Facing of a wreck, in radians; craters ignore it. */
  angle: number;
}

/**
 * Blue's half of Verdant Divide, near the two routes out of the base: east
 * toward the lower bridge and north toward the upper-left bridge. Red's half
 * is the point mirror, so neither side looks different.
 */
const VERDANT_DIVIDE_BLUE: readonly SceneryPiece[] = [
  { kind: "crater", tileX: 37, tileY: 40, angle: 0 },
  { kind: "wreck", tileX: 40, tileY: 38, angle: 0.5 },
  { kind: "crater", tileX: 12, tileY: 22, angle: 0 },
  { kind: "wreck", tileX: 14, tileY: 20, angle: -1.1 },
];

const OPEN = 0;

/** The mirrored scenery for a battlefield; only Verdant Divide has any yet. */
export function sceneryLayout(
  map: Pick<Battlefield, "width" | "height" | "terrain"> & { id?: string },
): SceneryPiece[] {
  if (map.id !== undefined && map.id !== "verdant-divide") return [];
  const mirrored = VERDANT_DIVIDE_BLUE.map((piece) => ({
    ...piece,
    tileX: map.width - 1 - piece.tileX,
    tileY: map.height - 1 - piece.tileY,
    angle: piece.angle + Math.PI,
  }));
  // Only open ground: never on rock, water, forest or a bridge.
  return [...VERDANT_DIVIDE_BLUE, ...mirrored].filter(
    (piece) => map.terrain[piece.tileY * map.width + piece.tileX] === OPEN,
  );
}

/**
 * The scenery drawn. Under live sight (#358) all of it: it is part of the
 * fixed, public battlefield like rocks and trees, so it is always drawn and,
 * out of sight, blurred with the rest of the terrain by the fog. Under the
 * permanent shroud, only on tiles the player has explored.
 */
export function visibleScenery(state: SceneryView): SceneryPiece[] {
  return sceneryLayout(state.map).filter((piece) => sceneryShown(state, piece));
}

type SceneryView = Pick<GameState, "map" | "explored" | "liveSight">;

/** Whether one piece is drawn; see `visibleScenery`. */
function sceneryShown(state: SceneryView, piece: SceneryPiece): boolean {
  return (
    state.liveSight === true ||
    state.explored[0][piece.tileY * state.map.width + piece.tileX] === 1
  );
}

let drawn: readonly SceneryPiece[] = [];
/** The scenery drawn on the last frame, for development checks and tests. */
export const drawnScenery = (): readonly SceneryPiece[] => drawn;

/** Above the ground image (-1), below ground marks (-0.5) and every unit. */
const DEPTH = -0.75;
const CRATER_TEXTURE = "scenery-crater";
const SCORCH_TEXTURE = "scenery-scorch";

/** A small seeded generator, so every texture looks the same each visit. */
function seeded(seed: number) {
  let value = seed >>> 0 || 1;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

/** An irregular closed blob: a circle whose radius wanders with noise. */
function blob(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rough: number,
  random: () => number,
) {
  const steps = 28;
  const wobble = Array.from(
    { length: steps },
    () => 1 + (random() - 0.5) * rough,
  );
  c.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2,
      k = wobble[i % steps]!;
    const x = cx + Math.cos(a) * rx * k,
      y = cy + Math.sin(a) * ry * k;
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.closePath();
}

/** Soft dark burn: overlapping translucent blobs, fading at the edges. */
function scorch(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  random: () => number,
) {
  for (let i = 0; i < 7; i++) {
    const k = 1 - i * 0.11;
    c.fillStyle = `rgba(24, 18, 10, ${0.07 + i * 0.025})`;
    blob(c, cx, cy, rx * k, ry * k, 0.35, random);
    c.fill();
  }
  // Radial burn streaks thrown outward by the blast.
  c.strokeStyle = "rgba(20, 15, 9, 0.28)";
  c.lineCap = "round";
  for (let i = 0; i < 14; i++) {
    const a = random() * Math.PI * 2,
      inner = 0.35 + random() * 0.2,
      outer = 0.85 + random() * 0.35;
    c.lineWidth = 1 + random() * 2.5;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * rx * inner, cy + Math.sin(a) * ry * inner);
    c.lineTo(cx + Math.cos(a) * rx * outer, cy + Math.sin(a) * ry * outer);
    c.stroke();
  }
}

/** Small clods, stones and fragments scattered around a point. */
function debris(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count: number,
  colors: readonly string[],
  random: () => number,
) {
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2,
      d = 0.75 + random() * 0.45;
    const x = cx + Math.cos(a) * rx * d,
      y = cy + Math.sin(a) * ry * d,
      size = 1.2 + random() * 2.6;
    c.fillStyle = colors[Math.floor(random() * colors.length)]!;
    blob(c, x, y, size, size * 0.75, 0.6, random);
    c.fill();
  }
}

function canvasTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  paint: (c: CanvasRenderingContext2D) => void,
) {
  if (scene.textures.exists(key)) return;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext("2d")!);
  scene.textures.addCanvas(key, canvas);
}

/** Paints the crater and the wreck's scorch decal once per page. */
function ensureTextures(scene: Phaser.Scene): void {
  canvasTexture(scene, CRATER_TEXTURE, 128, 96, (c) => {
    const random = seeded(315);
    scorch(c, 64, 50, 60, 42, random);
    // Raised dirt rim, lit from the top left, with a soft outer edge.
    c.fillStyle = "rgba(122, 101, 66, 0.75)";
    blob(c, 64, 48, 30, 21, 0.25, random);
    c.fill();
    c.fillStyle = "rgba(170, 146, 100, 0.6)";
    blob(c, 61, 45, 26, 17, 0.25, random);
    c.fill();
    // The bowl: darker and uneven, deepest toward the lower right.
    const bowl = c.createRadialGradient(68, 52, 2, 64, 49, 24);
    bowl.addColorStop(0, "rgba(12, 9, 6, 0.95)");
    bowl.addColorStop(0.6, "rgba(38, 28, 17, 0.9)");
    bowl.addColorStop(1, "rgba(70, 54, 33, 0.6)");
    c.fillStyle = bowl;
    blob(c, 65, 50, 21, 14, 0.3, random);
    c.fill();
    debris(
      c,
      64,
      48,
      38,
      27,
      22,
      ["#5d4a30", "#7b6644", "#3b2f20", "#8d8270"],
      random,
    );
  });
  canvasTexture(scene, SCORCH_TEXTURE, 128, 96, (c) => {
    const random = seeded(1315);
    scorch(c, 64, 50, 58, 38, random);
    debris(
      c,
      64,
      50,
      44,
      30,
      18,
      ["#2b2926", "#3d3a35", "#4a3a2a", "#1c1b19"],
      random,
    );
  });
}

/**
 * A burnt copy of one frame of the Tank sheet: greyscale, darkened and warmed
 * a little, so it reads as a dead tank with no team colour. Built once.
 */
function charredTankTexture(scene: Phaser.Scene, frame: number): string {
  const key = `scenery-wreck-${frame}`;
  if (scene.textures.exists(key)) return key;
  const source = scene.textures.getFrame(sheetTexture("tank", 0), frame);
  const canvas = document.createElement("canvas");
  canvas.width = source.cutWidth;
  canvas.height = source.cutHeight;
  const c = canvas.getContext("2d")!;
  c.drawImage(
    source.source.image as CanvasImageSource,
    source.cutX,
    source.cutY,
    source.cutWidth,
    source.cutHeight,
    0,
    0,
    source.cutWidth,
    source.cutHeight,
  );
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    // Keep the sprite's shading (stretched contrast) in a burnt brown-black.
    const grey = 0.3 * data[i]! + 0.59 * data[i + 1]! + 0.11 * data[i + 2]!;
    const shade = Math.max(0, Math.min(255, (grey - 128) * 1.45 + 92));
    data[i] = Math.min(255, shade * 1.08 + 14);
    data[i + 1] = shade * 0.92 + 6;
    data[i + 2] = shade * 0.78;
  }
  c.putImageData(pixels, 0, 0);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/**
 * Draws the scenery as ground images: a painted crater, or a charred,
 * half-sunk copy of the game's own Tank sprite on a scorch mark. Images are
 * created once per battlefield and shown where `visibleScenery` says.
 */
const keyOf = (map: GameState["map"]) =>
  `${map.id ?? "verdant-divide"}:${map.width}x${map.height}`;

export class SceneryRenderer {
  private images: Phaser.GameObjects.Image[][] = [];
  private pieces: SceneryPiece[] = [];
  /** The battlefield the images were built for; observed maps are copies. */
  private built: string | undefined;

  constructor(private readonly scene: Phaser.Scene) {}

  private build(map: GameState["map"]): void {
    this.reset();
    this.built = keyOf(map);
    ensureTextures(this.scene);
    this.pieces = sceneryLayout(map);
    this.images = this.pieces.map((piece) => {
      const x = (piece.tileX + 0.5) * TILE_PIXELS,
        y = (piece.tileY + 0.5) * TILE_PIXELS;
      const add = (key: string, frame?: number) =>
        this.scene.add
          .image(x, y, key, frame)
          .setDepth(DEPTH)
          .setVisible(false);
      if (piece.kind === "crater")
        return [add(CRATER_TEXTURE).setDisplaySize(112, 84)];
      const sheet = entitySheet("tank")!;
      const hull = add(
        charredTankTexture(this.scene, sheetFrame("tank", piece.angle)),
      )
        .setOrigin(sheet.origin.x, sheet.origin.y)
        .setDisplaySize(sheet.displaySize, sheet.displaySize)
        // Burnt, no team colour; sunk a little into the ground.
        .setY(y + 6);
      return [add(SCORCH_TEXTURE).setDisplaySize(124, 92), hull];
    });
  }

  render(state: SceneryView): void {
    if (keyOf(state.map) !== this.built) this.build(state.map);
    const shown: SceneryPiece[] = [];
    this.pieces.forEach((piece, i) => {
      const visible = sceneryShown(state, piece);
      for (const image of this.images[i]!) image.setVisible(visible);
      if (visible) shown.push(piece);
    });
    drawn = shown;
  }

  /** Every scenery image, for the fog's blurred copy of the terrain. */
  allImages(): Phaser.GameObjects.Image[] {
    return this.images.flat();
  }

  reset(): void {
    for (const group of this.images) for (const image of group) image.destroy();
    this.images = [];
    this.pieces = [];
    this.built = undefined;
  }
}

/**
 * Lingering smoke over the drawn scenery, reusing the game's destruction
 * smoke: each wreck keeps two staggered plumes going and each crater a thin
 * puff. Cycles follow the match tick, so the smoke pauses with the game.
 */
export function scenerySmoke(
  pieces: readonly SceneryPiece[],
  tick: number,
): SmokeSource[] {
  const loop = (
    piece: SceneryPiece,
    kind: SmokeSource["kind"],
    lifetime: number,
    offset: number,
    seed: number,
  ): SmokeSource => {
    const phase = (tick + offset) % lifetime;
    return {
      kind,
      x: (piece.tileX + 0.5) * 1000,
      y: (piece.tileY + 0.5) * 1000,
      tick: tick - phase,
      lifetime,
      seed,
      // The ground layer is above the wreck, so no smoke scorch on top of it.
      scorch: false,
    };
  };
  return pieces.flatMap((piece, i) =>
    piece.kind === "wreck"
      ? [
          loop(piece, "plume", PLUME_TICKS, 0, i * 7 + 1),
          loop(piece, "plume", PLUME_TICKS, PLUME_TICKS / 2, i * 7 + 4),
        ]
      : [loop(piece, "puff", PUFF_TICKS, i * 5, i * 7 + 2)],
  );
}
