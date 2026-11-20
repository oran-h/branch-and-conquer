import type Phaser from "phaser";
import type { Battlefield, GameState } from "@bac/shared";
import { ROCK_SHEET, TERRAIN_SHEET } from "../art/units3d";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

/** Crystals drawn on each deposit, spread inside this many screen pixels. */
const CRYSTALS_PER_DEPOSIT = 7;
const DEPOSIT_SPREAD = { x: 34, y: 22 };
/** Rocks are drawn a little smaller than a frame so each stays near its tile. */
const ROCK_SCALE = 0.86;

const TREE_VARIANTS = [
  {
    key: "terrain-tree-0",
    tiers: [
      { y: 42, rx: 22, ry: 14, fill: "#284c27", rim: "#183018" },
      { y: 31, rx: 19, ry: 13, fill: "#366430", rim: "#21401e" },
      { y: 20, rx: 14, ry: 11, fill: "#4a803b", rim: "#2c5425" },
    ],
    top: "#76ab5366",
  },
  {
    key: "terrain-tree-1",
    tiers: [
      { y: 43, rx: 23, ry: 13, fill: "#214424", rim: "#142b16" },
      { y: 33, rx: 18, ry: 12, fill: "#2e592d", rim: "#1b381b" },
      { y: 23, rx: 13, ry: 10, fill: "#3f7037", rim: "#254922" },
    ],
    top: "#679c4b60",
  },
  {
    key: "terrain-tree-2",
    tiers: [
      { y: 40, rx: 20, ry: 14, fill: "#2f5328", rim: "#1c3618" },
      { y: 29, rx: 17, ry: 13, fill: "#3e6c31", rim: "#24441f" },
      { y: 18, rx: 12, ry: 11, fill: "#568a3e", rim: "#335925" },
    ],
    top: "#86b95b6a",
  },
] as const;

function ensureTreeTextures(scene: Phaser.Scene): void {
  for (const variant of TREE_VARIANTS) {
    if (scene.textures.exists(variant.key)) continue;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 72;
    const c = canvas.getContext("2d")!;
    // Ground shadow
    c.fillStyle = "#10201466";
    c.beginPath();
    c.ellipse(32, 60, 21, 8, 0, 0, Math.PI * 2);
    c.fill();
    // Trunk
    c.fillStyle = "#4d3523";
    c.fillRect(28, 44, 8, 16);
    c.fillStyle = "#2b1c11";
    c.fillRect(33, 44, 3, 16);
    // Layered cel-shaded foliage canopy
    for (const layer of variant.tiers) {
      c.fillStyle = layer.rim;
      c.beginPath();
      c.ellipse(32, layer.y + 2, layer.rx, layer.ry, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = layer.fill;
      c.beginPath();
      c.ellipse(31, layer.y, layer.rx - 1.5, layer.ry - 1.5, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = variant.top;
    c.beginPath();
    c.ellipse(27, 14, 6, 4, -0.3, 0, Math.PI * 2);
    c.fill();
    scene.textures.addCanvas(variant.key, canvas);
  }
}

/**
 * Draws rocks, forest trees, and crystals as depth-sorted sprites standing on
 * the ground. Each one is depth-sorted by its base like a unit, so a unit
 * behind a rock or tree is covered by it. Crystals start hidden and appear
 * only for deposits in the state passed to `render` (the player's observation),
 * because their artwork reaches past the deposit's tile and would otherwise
 * peek out of the shroud.
 */
export class TerrainRenderer {
  private rocks: Phaser.GameObjects.Image[] = [];
  /** Crystal images of each deposit, with the frame each shows while full. */
  private crystals = new Map<
    number,
    { image: Phaser.GameObjects.Image; frame: number }[]
  >();
  private depleted = new Map<number, boolean>();
  /** Deposits whose crystals are currently shown. */
  private shown = new Set<number>();

  constructor(
    private readonly scene: Phaser.Scene,
    map: Battlefield,
    seed: number,
  ) {
    this.build(map, seed);
  }

  private build(map: Battlefield, seed: number): void {
    ensureTreeTextures(this.scene);
    // Seeded so a match always looks the same; it never affects the simulation.
    let value = (seed ^ 0x9e3779b9) >>> 0;
    const random = () => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 4294967296;
    };
    const pick = (frames: readonly number[]) =>
      frames[Math.floor(random() * frames.length)]!;
    const place = (x: number, y: number, frame: number, size: number) =>
      this.scene.add
        .image(x, y, TERRAIN_SHEET.texture, frame)
        .setOrigin(TERRAIN_SHEET.origin.x, TERRAIN_SHEET.origin.y)
        .setDisplaySize(size, size)
        .setDepth(y);
    const { frames, displaySize } = TERRAIN_SHEET;
    const isRock = (tx: number, ty: number) =>
      tx >= 0 &&
      ty >= 0 &&
      tx < map.width &&
      ty < map.height &&
      map.terrain[ty * map.width + tx] === 1;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++) {
        const tile = map.terrain[y * map.width + x];
        if (tile === 1) {
          const rockNeighbors =
            (isRock(x - 1, y) ? 1 : 0) +
            (isRock(x + 1, y) ? 1 : 0) +
            (isRock(x, y - 1) ? 1 : 0) +
            (isRock(x, y + 1) ? 1 : 0);
          const ridgeBoost = rockNeighbors >= 2 ? 1.12 : 1.0;
          const baseY = (y + 0.6) * TILE_PIXELS;
          const rockSize = displaySize * ROCK_SCALE * ridgeBoost;
          this.rocks.push(
            this.scene.add
              .image(
                (x + 0.5 + (random() - 0.5) * 0.08) * TILE_PIXELS,
                baseY,
                ROCK_SHEET.texture,
                pick(ROCK_SHEET.frames),
              )
              .setOrigin(ROCK_SHEET.origin.x, ROCK_SHEET.origin.y)
              .setDisplaySize(rockSize, rockSize)
              .setDepth(baseY),
          );
        } else if (tile === 4) {
          const baseY = (y + 0.72 + (random() - 0.5) * 0.08) * TILE_PIXELS;
          const treeSize = 42 + random() * 11;
          const variant =
            TREE_VARIANTS[(x * 73 + y * 37) % TREE_VARIANTS.length]!;
          this.rocks.push(
            this.scene.add
              .image(
                (x + 0.5 + (random() - 0.5) * 0.16) * TILE_PIXELS,
                baseY,
                variant.key,
              )
              .setOrigin(0.5, 0.85)
              .setDisplaySize(treeSize, treeSize * 1.12)
              .setDepth(baseY),
          );
        }
      }
    for (const deposit of map.deposits) {
      const crystals: { image: Phaser.GameObjects.Image; frame: number }[] = [];
      for (let i = 0; i < CRYSTALS_PER_DEPOSIT; i++) {
        const large = i % 3 !== 2;
        const frame = pick(large ? frames.largeCrystals : frames.smallCrystals);
        crystals.push({
          frame,
          image: place(
            deposit.x * scale + (random() * 2 - 1) * DEPOSIT_SPREAD.x,
            deposit.y * scale + (random() * 2 - 1) * DEPOSIT_SPREAD.y,
            frame,
            displaySize * (0.7 + random() * 0.25),
          ).setVisible(false),
        });
      }
      this.crystals.set(deposit.id, crystals);
    }
  }

  /**
   * Shows the crystals of exactly the deposits in `state`, with exhausted
   * crystals on those that have run out.
   */
  render(state: GameState): void {
    const seen = new Set(state.map.deposits.map((d) => d.id));
    for (const [id, crystals] of this.crystals) {
      if (seen.has(id) === this.shown.has(id)) continue;
      if (seen.has(id)) this.shown.add(id);
      else this.shown.delete(id);
      for (const { image } of crystals) image.setVisible(seen.has(id));
    }
    for (const deposit of state.map.deposits) {
      const depleted = deposit.amount <= 0;
      if (this.depleted.get(deposit.id) === depleted) continue;
      this.depleted.set(deposit.id, depleted);
      for (const { image, frame } of this.crystals.get(deposit.id) ?? [])
        image.setFrame(depleted ? frame + TERRAIN_SHEET.depletedOffset : frame);
    }
  }

  reset(map: Battlefield, seed: number): void {
    for (const image of this.rocks) image.destroy();
    for (const crystals of this.crystals.values())
      for (const { image } of crystals) image.destroy();
    this.rocks = [];
    this.crystals.clear();
    this.depleted.clear();
    this.shown.clear();
    this.build(map, seed);
  }
}
