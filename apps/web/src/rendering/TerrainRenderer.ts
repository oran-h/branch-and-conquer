import type Phaser from "phaser";
import type { Battlefield, GameState } from "@bac/shared";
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
 * Crystals start hidden and appear only for deposits in the state passed to
 * `render` (the player's observation), because their artwork reaches past
 * the deposit's tile and would otherwise peek out of the shroud.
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
