import type Phaser from "phaser";
import type { Entity, GameState } from "@bac/shared";
import { HARVEST_CAPACITY, cargoCapacity } from "@bac/content";
import { carriedCreditValue } from "@bac/simulation";
import { TERRAIN_SHEET } from "../art/units3d";
import { WORLD_TO_SCREEN } from "./metrics";

const { largeCrystals, smallCrystals } = TERRAIN_SHEET.frames;
const SMALL = { frame: smallCrystals[1], size: 25 };
const MEDIUM = { frame: smallCrystals[0], size: 32 };
const FULL = { frame: largeCrystals[0], size: 31 };
const FLIGHT_TICKS = 6;

/** The load drawn for `cargo` out of a full load of `capacity`. */
export function carriedCrystals(cargo: number, capacity = HARVEST_CAPACITY) {
  if (cargo <= 0) return null;
  if (cargo >= capacity) return FULL;
  return cargo >= capacity / 2 ? MEDIUM : SMALL;
}

/** The load follows the same interpolated position and ground depth as its rover. */
export class HarvesterCargo {
  private readonly loads = new Map<number, Phaser.GameObjects.Image>();
  private motion?: MediaQueryList;
  constructor(private readonly scene: Phaser.Scene) {}

  update(
    vehicle: Entity,
    x: number,
    y: number,
    g: Phaser.GameObjects.Graphics,
  ): void {
    const capacity = cargoCapacity(vehicle.kind);
    const load = carriedCrystals(vehicle.cargo, capacity);
    let image = this.loads.get(vehicle.id);
    if (!load) {
      image?.setVisible(false);
      return;
    }
    const richCargo = carriedCreditValue(vehicle) > vehicle.cargo;
    g.fillStyle(richCargo ? 0xc084fc : 0xd9e895);
    g.fillRect(x - 12, y + 23, (24 * vehicle.cargo) / capacity, 2);
    if (!image) {
      image = this.scene.add
        .image(0, 0, TERRAIN_SHEET.texture)
        .setOrigin(0.5, 0.75);
      this.loads.set(vehicle.id, image);
    }
    if (richCargo) image.setTint(0xc084fc);
    else image.clearTint();
    image
      .setVisible(true)
      .setFrame(load.frame)
      .setDisplaySize(load.size, load.size)
      .setPosition(
        x - 5 * Math.cos(vehicle.facing),
        y - 10 - 4 * Math.sin(vehicle.facing),
      )
      .setDepth(y + 0.01);
  }

  drawPickups(
    state: GameState,
    interpolation: number,
    g: Phaser.GameObjects.Graphics,
  ): void {
    for (const event of state.events) {
      if (event.type !== "crystal-pickup") continue;
      const age = state.tick - 1 - event.tick + interpolation;
      const load = this.loads.get(event.entityId);
      if (age < 0 || age >= FLIGHT_TICKS || !load?.visible) continue;
      this.motion ??= window.matchMedia("(prefers-reduced-motion: reduce)");
      if (this.motion.matches) return;
      // As with other battle events, 'to' is the object acted on (the deposit).
      // The shards travel back to the rendered hold, including on the last batch
      // when the rover has already begun driving away.
      for (let shard = 0; shard < 2; shard++) {
        const t = (age - shard) / (FLIGHT_TICKS - 1);
        if (t < 0 || t >= 1) continue;
        const side = shard === 0 ? -1 : 1;
        const sourceX = event.to.x * WORLD_TO_SCREEN + side * 5;
        const sourceY = event.to.y * WORLD_TO_SCREEN - 8;
        const x = sourceX + (load.x - sourceX) * t;
        const y =
          sourceY + (load.y - 4 - sourceY) * t - Math.sin(t * Math.PI) * 10;
        g.fillStyle(0x698039);
        g.fillTriangle(x - 3, y, x + 1, y - 5, x + 2, y + 3);
        g.fillStyle(0xdbed9a);
        g.fillTriangle(x - 2, y, x + 1, y - 5, x + 1, y + 2);
      }
    }
  }

  remove(id: number): void {
    this.loads.get(id)?.destroy();
    this.loads.delete(id);
  }
}
