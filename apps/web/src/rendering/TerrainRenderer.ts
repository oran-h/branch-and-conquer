import type Phaser from "phaser";
import { DEFAULT_BATTLEFIELD } from "@bac/content";
import { alpineScenery } from "./alpine-scenery";
import type { Battlefield, GameState, ResourceDeposit } from "@bac/shared";
import { vantageOwner } from "@bac/simulation";
import { CRYSTAL_SHEET, GRANITE_SHEET, PINE_SHEET } from "../art/units3d";
import { bridgeDeckPatches, drawBridgeDecks } from "../art/battlefield-surface";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";
import { SpatialRegistry } from "./spatial-placement";

/** PBR crystal clusters drawn on each deposit, spread inside this many screen pixels. */
const CRYSTALS_PER_DEPOSIT = 4;
const DEPOSIT_SPREAD = { x: 34, y: 22 };

/**
 * Draws rocks, 3D conifer forest clusters, and crystals as depth-sorted sprites
 * standing on the ground. Each one is depth-sorted by its base like a unit, so
 * a unit behind a rock or tree is covered by it.
 * Crystal sprites follow the observer’s known deposits: a field shows as
 * many crystals as its share of capacity, and a field first known mid-match
 * (a bloom) is planted and sprouts.
 */
export class TerrainRenderer {
  private rocks = new Map<number, Phaser.GameObjects.Image[]>();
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
  ) {
    this.build(map, seed);
  }

  private build(map: Battlefield, seed: number): void {
    // Seeded so a match always looks the same; it never affects the simulation.
    let value = (seed ^ 0x9e3779b9) >>> 0;
    const random = () => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 4294967296;
    };
    const pick = (frames: readonly number[]) =>
      frames[Math.floor(random() * frames.length)]!;
    if (map.id === "alpine-spring")
      this.alpine = alpineScenery(this.scene, map, random);
    else {
      const tileAt = (tx: number, ty: number) =>
        tx >= 0 && ty >= 0 && tx < map.width && ty < map.height
          ? map.terrain[ty * map.width + tx]
          : -1;
      const elevAt = (tx: number, ty: number) =>
        tx >= 0 && ty >= 0 && tx < map.width && ty < map.height
          ? (map.elevation?.[ty * map.width + tx] ?? 0)
          : 0;
      const isRock = (tx: number, ty: number) => tileAt(tx, ty) === 1;
      const isForest = (tx: number, ty: number) => tileAt(tx, ty) === 4;
      const isCliffEdge = (tx: number, ty: number) => {
        const e = elevAt(tx, ty);
        return (
          elevAt(tx - 1, ty) !== e ||
          elevAt(tx + 1, ty) !== e ||
          elevAt(tx, ty - 1) !== e ||
          elevAt(tx, ty + 1) !== e
        );
      };
      const registry = new SpatialRegistry();

      // Pass 1: Geological ridge-aligned granite placement
      // (Hero ridge outcrops in interiors -> Medium crags aligned along ridge flanks -> Small edge boulders)
      for (let y = 0; y < map.height; y++)
        for (let x = 0; x < map.width; x++) {
          const index = y * map.width + x;
          if (map.terrain[index] !== 1 || map.id === "copper-spring") continue;
          const nW = isRock(x - 1, y) ? 1 : 0;
          const nE = isRock(x + 1, y) ? 1 : 0;
          const nN = isRock(x, y - 1) ? 1 : 0;
          const nS = isRock(x, y + 1) ? 1 : 0;
          const rockNeighbors = nW + nE + nN + nS;
          const horizRidge = nW + nE > nN + nS;

          const tier =
            rockNeighbors >= 3
              ? "hero"
              : rockNeighbors === 2
                ? "medium"
                : "boulder";
          const frames =
            tier === "hero"
              ? GRANITE_SHEET.hero
              : tier === "medium"
                ? GRANITE_SHEET.medium
                : GRANITE_SHEET.boulder;
          const rockSize =
            tier === "hero"
              ? 122 + random() * 26
              : tier === "medium"
                ? 88 + random() * 22
                : 58 + random() * 18;
          const footprint = tier === "hero" ? 39 : tier === "medium" ? 28 : 18;
          const rx = (x + 0.5 + (random() - 0.5) * 0.36) * TILE_PIXELS;
          const baseY = (y + 0.6 + (random() - 0.5) * 0.24) * TILE_PIXELS;

          if (!registry.canPlace(rx, baseY, footprint, { rock: 0.8 })) {
            continue;
          }

          // Subtle aspect ratio alignment along the geological ridge axis (wider along horizontal ridges)
          const aspectW = horizRidge
            ? 1.06 + random() * 0.1
            : 0.94 + random() * 0.1;
          const aspectH = horizRidge
            ? 0.84 + random() * 0.1
            : 0.92 + random() * 0.12;
          const rockTints = [0xffffff, 0xf4f2ec, 0xeaece8, 0xf7f5ef];
          const items: Phaser.GameObjects.Image[] = [
            this.scene.add
              .image(rx, baseY, GRANITE_SHEET.texture, pick(frames))
              .setOrigin(GRANITE_SHEET.origin.x, GRANITE_SHEET.origin.y)
              .setDisplaySize(rockSize * aspectW, rockSize * aspectH)
              .setFlipX(random() < 0.5)
              .setTint(rockTints[Math.floor(random() * rockTints.length)]!)
              .setDepth(baseY),
          ];
          registry.add(rx, baseY, footprint, "rock");
          this.rocks.set(index, items);
        }

      // Pass 2: Variable-density botanical conifer groves (dense tall core -> mid ring -> feathered edge saplings)
      for (let y = 0; y < map.height; y++)
        for (let x = 0; x < map.width; x++) {
          const index = y * map.width + x;
          const tile = map.terrain[index];
          if (tile !== 4 && tile !== 6) continue;
          if (isCliffEdge(x, y)) continue;
          const items: Phaser.GameObjects.Image[] = [];
          if (tile === 6) {
            // Sparse forest (slow terrain): light botanical saplings & young pines at v5 scale
            if (random() < 0.72) {
              const sx = (x + 0.5 + (random() - 0.5) * 0.52) * TILE_PIXELS;
              const sy = (y + 0.7 + (random() - 0.5) * 0.36) * TILE_PIXELS;
              const sSize = 62 + random() * 24;
              if (
                registry.canPlace(sx, sy, sSize * 0.2, {
                  rock: 1.2,
                  tree: 0.76,
                })
              ) {
                items.push(
                  this.scene.add
                    .image(sx, sy, PINE_SHEET.texture, pick(PINE_SHEET.scrubs))
                    .setOrigin(PINE_SHEET.origin.x, PINE_SHEET.origin.y)
                    .setDisplaySize(sSize, sSize)
                    .setFlipX(random() < 0.5)
                    .setDepth(sy),
                );
                registry.add(sx, sy, sSize * 0.2, "tree");
              }
            }
            if (items.length > 0) this.rocks.set(index, items);
            continue;
          }
          const forestNeighbors =
            (isForest(x - 1, y) ? 1 : 0) +
            (isForest(x + 1, y) ? 1 : 0) +
            (isForest(x, y - 1) ? 1 : 0) +
            (isForest(x, y + 1) ? 1 : 0);
          const isCore = forestNeighbors >= 3;
          const isEdge = forestNeighbors <= 1;
          if (isCore && random() < 0.16) continue;
          const tx = (x + 0.5 + (random() - 0.5) * 0.5) * TILE_PIXELS;
          const baseY = (y + 0.7 + (random() - 0.5) * 0.36) * TILE_PIXELS;
          // Unified ~34 px/unit Vertical Slice v5 conifer scale (majestic 122-160px mature pines!)
          const treeSize = isCore
            ? 122 + random() * 38
            : isEdge
              ? 74 + random() * 28
              : 98 + random() * 32;
          const treeFootprint = treeSize * 0.17;

          if (
            registry.canPlace(tx, baseY, treeFootprint, {
              rock: 1.2,
              tree: isCore ? 0.54 : 0.68,
            })
          ) {
            const tintPool = [0xffffff, 0xf5f9eb, 0xebf3de, 0xf7f5e4, 0xe4eed6];
            items.push(
              this.scene.add
                .image(
                  tx,
                  baseY,
                  PINE_SHEET.texture,
                  pick(
                    isEdge && random() < 0.3
                      ? PINE_SHEET.scrubs
                      : PINE_SHEET.trees,
                  ),
                )
                .setOrigin(PINE_SHEET.origin.x, PINE_SHEET.origin.y)
                .setDisplaySize(treeSize, treeSize)
                .setFlipX(random() < 0.5)
                .setTint(tintPool[Math.floor(random() * tintPool.length)]!)
                .setDepth(baseY),
            );
            registry.add(tx, baseY, treeFootprint, "tree");
          }

          // Graduated woodland edge saplings & understory
          if (random() < (isCore ? 0.44 : isEdge ? 0.38 : 0.42)) {
            const isScrub = !isCore && random() < 0.65;
            const cx = (x + 0.5 + (random() - 0.5) * 0.66) * TILE_PIXELS;
            const cy = (y + 0.72 + (random() - 0.5) * 0.44) * TILE_PIXELS;
            const cSize = isScrub ? 56 + random() * 22 : 84 + random() * 28;
            if (
              registry.canPlace(cx, cy, cSize * 0.18, {
                rock: 1.22,
                tree: 0.6,
              })
            ) {
              items.push(
                this.scene.add
                  .image(
                    cx,
                    cy,
                    PINE_SHEET.texture,
                    pick(isScrub ? PINE_SHEET.scrubs : PINE_SHEET.trees),
                  )
                  .setOrigin(PINE_SHEET.origin.x, PINE_SHEET.origin.y)
                  .setDisplaySize(cSize, cSize)
                  .setFlipX(random() < 0.5)
                  .setDepth(cy),
              );
              registry.add(cx, cy, cSize * 0.18, "tree");
            }
          }
          if (items.length > 0) this.rocks.set(index, items);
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
    const rich = deposit.tier === "rich";
    const crystals: { image: Phaser.GameObjects.Image; frame: number }[] = [];
    for (let i = 0; i < CRYSTALS_PER_DEPOSIT; i++) {
      const isCenter = i === 0;
      const frame =
        CRYSTAL_SHEET.active[
          Math.floor(random() * CRYSTAL_SHEET.active.length)
        ]!;
      const angle =
        (i / Math.max(1, CRYSTALS_PER_DEPOSIT - 1)) * Math.PI * 2 +
        random() * 0.5;
      const ox = isCenter
        ? 0
        : Math.cos(angle) * DEPOSIT_SPREAD.x * (0.65 + random() * 0.4);
      const oy = isCenter
        ? 0
        : Math.sin(angle) * DEPOSIT_SPREAD.y * (0.65 + random() * 0.4);
      const size = isCenter
        ? CRYSTAL_SHEET.displaySize * 1.15
        : CRYSTAL_SHEET.displaySize * (0.82 + random() * 0.18);
      const y = deposit.y * scale + oy;
      const image = this.scene.add
        .image(deposit.x * scale + ox, y, CRYSTAL_SHEET.texture, frame)
        .setOrigin(CRYSTAL_SHEET.origin.x, CRYSTAL_SHEET.origin.y)
        .setDisplaySize(size, size)
        .setDepth(y)
        .setFlipX(random() < 0.5)
        .setVisible(false);
      if (rich && deposit.amount > 0) image.setTint(0xc084fc);
      crystals.push({ frame, image });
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
    const isVerdantPbr =
      (map.id ?? DEFAULT_BATTLEFIELD) === "verdant-divide" &&
      this.scene.textures.exists("verdant-meadow");
    const meadowImg = isVerdantPbr
      ? (this.scene.textures
          .get("verdant-meadow")
          .getSourceImage() as HTMLImageElement)
      : null;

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

      if (meadowImg) {
        // Sample the exact baked 3D PBR bridge pixels (masked cleanly to bridge tiles)
        // so ships sail visibly under our 3D PBR bridges without a 2D grey box overlay!
        c.save();
        c.beginPath();
        for (let y = patch.y0; y <= patch.y1; y++) {
          for (let x = patch.x0; x <= patch.x1; x++) {
            if (map.terrain[y * map.width + x] !== 3) continue;
            c.rect(
              x * TILE_PIXELS - 2,
              y * TILE_PIXELS - 8,
              TILE_PIXELS + 4,
              TILE_PIXELS + 10,
            );
          }
        }
        c.clip();
        c.drawImage(
          meadowImg,
          0,
          0,
          map.width * TILE_PIXELS,
          map.height * TILE_PIXELS,
        );
        c.restore();
      } else {
        drawBridgeDecks(c, map, patch);
      }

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
    for (const [index, images] of this.rocks) {
      if (state.map.terrain[index] === 0) {
        for (const image of images) image.destroy();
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
      const rich = deposit?.tier === "rich";
      crystals.forEach(({ image, frame }, index) => {
        image.setFrame(depleted ? frame + CRYSTAL_SHEET.depletedOffset : frame);
        if (rich && !depleted) image.setTint(0xc084fc);
        else image.clearTint();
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

  reset(map: Battlefield, seed: number): void {
    for (const images of this.rocks.values())
      for (const image of images) image.destroy();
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
    this.build(map, seed);
  }
}
