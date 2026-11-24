import type Phaser from "phaser";
import { alpineScenery } from "./alpine-scenery";
import type { Battlefield, GameState, ResourceDeposit } from "@bac/shared";
import { settings, type TerrainStyle } from "../settings";
import { vantageOwner } from "@bac/simulation";
import { ROCK_SHEET, TERRAIN_SHEET } from "../art/units3d";
import { bridgeDeckPatches, drawBridgeDecks } from "../art/battlefield-surface";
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
 * behind a rock or tree is covered by it.
 * Crystal sprites follow the observer’s known deposits: a field shows as
 * many crystals as its share of capacity, and a field first known mid-match
 * (a bloom) is planted and sprouts.
 */
export class TerrainRenderer {
  private rocks = new Map<number, Phaser.GameObjects.Image>();
  private alpine?: ReturnType<typeof alpineScenery>;
  private bridges: Phaser.GameObjects.Image[] = [];
  /** Crystal images of each deposit, with the frame each shows while full. */
  private crystals = new Map<
    number,
    { image: Phaser.GameObjects.Image; frame: number }[]
  >();
  private vantageGraphics?: Phaser.GameObjects.Graphics;
  private vantageStateKey = "";
  /** Crystals shown per field: -2 hidden, -1 spent, else the count. */
  private shown = new Map<number, number>();

  constructor(
    private readonly scene: Phaser.Scene,
    map: Battlefield,
    seed: number,
    style: TerrainStyle = settings().terrainStyle,
  ) {
    this.build(map, seed, style);
  }

  private build(map: Battlefield, seed: number, style: TerrainStyle): void {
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
    if (map.id === "alpine-spring")
      this.alpine = alpineScenery(this.scene, map, random);
    else {
      const isRock = (tx: number, ty: number) =>
        tx >= 0 &&
        ty >= 0 &&
        tx < map.width &&
        ty < map.height &&
        map.terrain[ty * map.width + tx] === 1;
      for (let y = 0; y < map.height; y++)
        for (let x = 0; x < map.width; x++) {
          const index = y * map.width + x;
          const tile = map.terrain[index];
          if (tile === 1 && map.id !== "copper-spring") {
            if (style === "classic") {
              // Consume the same jitter draw as Realistic so trees and crystals keep identical poses.
              random();
              this.rocks.set(
                index,
                place(
                  (x + 0.5) * TILE_PIXELS,
                  (y + 0.6) * TILE_PIXELS,
                  pick(frames.rocks),
                  displaySize * ROCK_SCALE,
                ),
              );
              continue;
            }
            const rockNeighbors =
              (isRock(x - 1, y) ? 1 : 0) +
              (isRock(x + 1, y) ? 1 : 0) +
              (isRock(x, y - 1) ? 1 : 0) +
              (isRock(x, y + 1) ? 1 : 0);
            const ridgeBoost = rockNeighbors >= 2 ? 1.12 : 1.0;
            const baseY = (y + 0.6) * TILE_PIXELS;
            const rockSize = displaySize * ROCK_SCALE * ridgeBoost;
            this.rocks.set(
              index,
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
            this.rocks.set(
              index,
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
    }
    this.buildBridgeDecks(map);
    for (const deposit of map.deposits) {
      // A salvage pile (from a restored snapshot) is drawn by SalvageRenderer.
      if (deposit.salvage) continue;
      this.crystals.set(deposit.id, this.plant(deposit, random));
    }
    this.vantageGraphics = this.scene.add.graphics().setDepth(2);
    this.vantageStateKey = "";
  }

  /**
   * Crystal images for one field, scattered by `random` and hidden until
   * `render` shows them. Fields present at the start share the map's stream,
   * so their look is unchanged; fields that bloom later get a stream of their
   * own, seeded by the match and their id.
   */
  private plant(
    deposit: ResourceDeposit,
    random: () => number,
  ): { image: Phaser.GameObjects.Image; frame: number }[] {
    const { frames, displaySize } = TERRAIN_SHEET;
    const crystals: { image: Phaser.GameObjects.Image; frame: number }[] = [];
    for (let i = 0; i < CRYSTALS_PER_DEPOSIT; i++) {
      const large = i % 3 !== 2;
      const list = large ? frames.largeCrystals : frames.smallCrystals;
      const frame = list[Math.floor(random() * list.length)]!;
      const x = deposit.x * scale + (random() * 2 - 1) * DEPOSIT_SPREAD.x,
        y = deposit.y * scale + (random() * 2 - 1) * DEPOSIT_SPREAD.y,
        size = displaySize * (0.7 + random() * 0.25);
      crystals.push({
        frame,
        image: this.scene.add
          .image(x, y, TERRAIN_SHEET.texture, frame)
          .setOrigin(TERRAIN_SHEET.origin.x, TERRAIN_SHEET.origin.y)
          .setDisplaySize(size, size)
          .setDepth(y)
          .setVisible(false),
      });
    }
    return crystals;
  }

  /** A bloom's crystals sprout from the ground over half a second. */
  private sprout(
    crystals: readonly { image: Phaser.GameObjects.Image }[],
  ): void {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduced) return;
    crystals.forEach(({ image }, index) => {
      const scaleX = image.scaleX,
        scaleY = image.scaleY;
      image.setScale(0);
      this.scene.tweens.add({
        targets: image,
        scaleX,
        scaleY,
        duration: 450,
        delay: index * 60,
        ease: "Back.Out",
      });
    });
  }

  /**
   * A deck image for each bridge, drawn above the ships (which sit just below
   * depth 0, see EntityRenderer) and below everything on the ground, so a ship
   * that sails under a bridge disappears under its deck instead of floating
   * over it, and comes out on the other side.
   */
  private buildBridgeDecks(map: Battlefield): void {
    const density = 2;
    bridgeDeckPatches(map).forEach((patch, index) => {
      const key = `bridge-deck-${index}`;
      const width = (patch.x1 - patch.x0 + 1) * TILE_PIXELS,
        height = (patch.y1 - patch.y0 + 1) * TILE_PIXELS;
      const canvas = document.createElement("canvas");
      canvas.width = width * density;
      canvas.height = height * density;
      const c = canvas.getContext("2d")!;
      c.scale(density, density);
      c.translate(-patch.x0 * TILE_PIXELS, -patch.y0 * TILE_PIXELS);
      drawBridgeDecks(c, map, patch);
      if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
      this.scene.textures.addCanvas(key, canvas);
      this.bridges.push(
        this.scene.add
          .image(patch.x0 * TILE_PIXELS, patch.y0 * TILE_PIXELS, key)
          .setOrigin(0)
          .setDisplaySize(width, height)
          .setDepth(0),
      );
    });
  }

  /**
   * Keeps the crystals in step with the living fields as this view knows
   * them: fields absent from `state` (unseen under fog of war, or spent
   * blooms) are hidden, a field shows as many crystals as its share of
   * capacity, spent fields show exhausted crystals, and a field first known
   * mid-match (a bloom) is planted and sprouts. Also removes sprites of
   * cleared rocks.
   */
  render(state: GameState): void {
    for (const [index, image] of this.rocks) {
      if (state.map.terrain[index] === 0) {
        image.destroy();
        this.rocks.delete(index);
      }
    }
    for (const [index, scenery] of this.alpine?.cliffs ?? []) {
      if (state.map.terrain[index] !== 0) continue;
      for (const item of scenery) item.destroy();
      this.alpine?.cliffs.delete(index);
    }
    for (const deposit of state.map.deposits) {
      // Salvage piles are drawn by SalvageRenderer.
      if (deposit.salvage || this.crystals.has(deposit.id)) continue;
      let value = (state.seed ^ Math.imul(deposit.id, 0x9e3779b1)) >>> 0;
      const random = () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
      };
      const crystals = this.plant(deposit, random);
      this.crystals.set(deposit.id, crystals);
      if (deposit.bloom) this.sprout(crystals);
    }
    const known = new Map(state.map.deposits.map((d) => [d.id, d]));
    for (const [id, crystals] of this.crystals) {
      const deposit = known.get(id);
      const depleted = !!deposit && deposit.amount <= 0;
      const count = !deposit
        ? 0
        : depleted
          ? crystals.length
          : Math.max(
              1,
              Math.ceil(
                (crystals.length * deposit.amount) /
                  Math.max(1, deposit.capacity),
              ),
            );
      // -2 hidden, -1 spent, otherwise the number of crystals shown.
      const key = !deposit ? -2 : depleted ? -1 : count;
      if (this.shown.get(id) === key) continue;
      this.shown.set(id, key);
      crystals.forEach(({ image, frame }, index) => {
        image.setFrame(depleted ? frame + TERRAIN_SHEET.depletedOffset : frame);
        image.setVisible(index < count);
      });
    }
    const vps = state.map.vantagePoints ?? [];
    if (this.vantageGraphics && vps.length > 0) {
      const owners = vps.map((vp) => vantageOwner(state, vp));
      const key = owners.map((o) => (o === null ? "n" : String(o))).join(",");
      if (key !== this.vantageStateKey) {
        this.vantageStateKey = key;
        const g = this.vantageGraphics;
        g.clear();
        for (let i = 0; i < vps.length; i++) {
          const vp = vps[i]!;
          const owner = owners[i];
          const cx = vp.x * scale;
          const cy = vp.y * scale;
          const color =
            owner === 0 ? 0x4ea8de : owner === 1 ? 0xe05745 : 0xd8cfb0;
          g.fillStyle(color, owner === null ? 0.14 : 0.24);
          g.fillCircle(cx, cy, TILE_PIXELS * 0.36);
          g.lineStyle(2, color, 0.88);
          g.strokeCircle(cx, cy, TILE_PIXELS * 0.42);
          // Diamond beacon crosshair
          const r = TILE_PIXELS * 0.22;
          g.beginPath();
          g.moveTo(cx, cy - r);
          g.lineTo(cx + r, cy);
          g.lineTo(cx, cy + r);
          g.lineTo(cx - r, cy);
          g.closePath();
          g.strokePath();
        }
      }
    }
  }

  reset(
    map: Battlefield,
    seed: number,
    style: TerrainStyle = settings().terrainStyle,
  ): void {
    for (const image of this.rocks.values()) image.destroy();
    if (this.alpine) {
      for (const scenery of this.alpine.cliffs.values())
        for (const item of scenery) item.destroy();
      for (const item of this.alpine.decorations) item.destroy();
      this.alpine = undefined;
    }
    for (const image of this.bridges) image.destroy();
    for (const crystals of this.crystals.values())
      for (const { image } of crystals) image.destroy();
    this.vantageGraphics?.destroy();
    this.vantageGraphics = undefined;
    this.vantageStateKey = "";
    this.rocks.clear();
    this.bridges = [];
    this.crystals.clear();
    this.shown.clear();
    this.build(map, seed, style);
  }
}
