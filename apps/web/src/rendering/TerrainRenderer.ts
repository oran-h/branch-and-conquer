import type Phaser from "phaser";
import type { Battlefield, GameState, ResourceDeposit } from "@bac/shared";
import { ROCK_SHEET, TERRAIN_SHEET } from "../art/units3d";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

/** Crystals drawn on each deposit, spread inside this many screen pixels. */
const CRYSTALS_PER_DEPOSIT = 7;
const DEPOSIT_SPREAD = { x: 34, y: 22 };
/** Rocks are drawn a little smaller than a frame so each stays near its tile. */
const ROCK_SCALE = 0.86;

/**
 * Draws rocks and crystals as baked sprites standing on the ground. Each one
 * is depth-sorted by its base like a unit, so a unit behind a rock is covered
 * by it. This is drawing only: obstacles and deposits come from the map.
 */
export class TerrainRenderer {
  private rocks: Phaser.GameObjects.Image[] = [];
  /** Crystal images of each deposit, with the frame each shows while full. */
  private crystals = new Map<
    number,
    { image: Phaser.GameObjects.Image; frame: number }[]
  >();
  /** Crystals currently shown per field; -1 while it is spent. */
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
    const { displaySize } = TERRAIN_SHEET;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < map.width; x++)
        if (map.terrain[y * map.width + x] === 1) {
          const baseY = (y + 0.6) * TILE_PIXELS;
          const rockSize = displaySize * ROCK_SCALE;
          this.rocks.push(
            this.scene.add
              .image(
                (x + 0.5) * TILE_PIXELS,
                baseY,
                ROCK_SHEET.texture,
                pick(ROCK_SHEET.frames),
              )
              .setOrigin(ROCK_SHEET.origin.x, ROCK_SHEET.origin.y)
              .setDisplaySize(rockSize, rockSize)
              .setDepth(baseY),
          );
        }
    for (const deposit of map.deposits)
      this.crystals.set(deposit.id, this.plant(deposit, random));
  }

  /**
   * Crystal images for one field, scattered by `random`. Fields present at
   * the start share the map's stream, so their look is unchanged; fields that
   * bloom later get a stream of their own, seeded by the match and their id.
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
          .setDepth(y),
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
   * Keeps the crystals in step with the living fields: a field shows as many
   * crystals as its share of capacity, exhausted crystals once spent, blooms
   * sprout when they appear and their crystals go when they are spent.
   */
  render(state: GameState): void {
    const present = new Set<number>();
    for (const deposit of state.map.deposits) {
      present.add(deposit.id);
      let crystals = this.crystals.get(deposit.id);
      if (!crystals) {
        let value = (state.seed ^ Math.imul(deposit.id, 0x9e3779b1)) >>> 0;
        const random = () => {
          value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
          return value / 4294967296;
        };
        crystals = this.plant(deposit, random);
        this.crystals.set(deposit.id, crystals);
        this.sprout(crystals);
      }
      const depleted = deposit.amount <= 0;
      const shown = depleted
        ? crystals.length
        : Math.max(
            1,
            Math.ceil(
              (crystals.length * deposit.amount) /
                Math.max(1, deposit.capacity),
            ),
          );
      const key = depleted ? -1 : shown;
      if (this.shown.get(deposit.id) === key) continue;
      this.shown.set(deposit.id, key);
      crystals.forEach(({ image, frame }, index) => {
        image.setFrame(depleted ? frame + TERRAIN_SHEET.depletedOffset : frame);
        image.setVisible(index < shown);
      });
    }
    for (const [id, crystals] of this.crystals)
      if (!present.has(id)) {
        for (const { image } of crystals) image.destroy();
        this.crystals.delete(id);
        this.shown.delete(id);
      }
  }

  reset(map: Battlefield, seed: number): void {
    for (const image of this.rocks) image.destroy();
    for (const crystals of this.crystals.values())
      for (const { image } of crystals) image.destroy();
    this.rocks = [];
    this.crystals.clear();
    this.shown.clear();
    this.build(map, seed);
  }
}
