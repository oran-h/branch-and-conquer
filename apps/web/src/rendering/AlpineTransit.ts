import type Phaser from "phaser";
import {
  TILE,
  type Battlefield,
  type GameState,
  type Point,
} from "@bac/shared";
import { ALPINE_ART, alpineLake } from "../art/alpine-surface";
import { WORLD_TO_SCREEN as scale } from "./metrics";
import { SHROUD_DEPTH } from "./ShroudRenderer";

const GONDOLA_SIZE = 54;
const CABLE_HEIGHT = 48;

function groundPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function suspended(point: Point, t: number): Point {
  return { x: point.x, y: point.y - CABLE_HEIGHT + 12 * Math.sin(Math.PI * t) };
}

/** Alpine-only structures above the board, but under the ordinary fog. */
export class AlpineTransit {
  private readonly infrastructure: Phaser.GameObjects.Graphics;
  private readonly reflections: Phaser.GameObjects.Graphics;
  private readonly shadow: Phaser.GameObjects.Graphics;
  private cabin: Phaser.GameObjects.Image | undefined;
  private decorations: Phaser.GameObjects.GameObject[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    map: Battlefield,
  ) {
    this.reflections = scene.add.graphics().setDepth(-0.75);
    this.shadow = scene.add.graphics().setDepth(-0.65);
    this.infrastructure = scene.add.graphics().setDepth(2500);
    this.reset(map);
  }

  reset(map: Battlefield): void {
    this.reflections.clear();
    this.infrastructure.clear();
    this.shadow.clear();
    this.cabin?.destroy();
    this.cabin = undefined;
    for (const item of this.decorations) item.destroy();
    this.decorations = [];
    const stations = map.cableCar?.stations;
    if (!stations) return;
    const [first, second] = stations;
    const a = { x: first.x * scale, y: first.y * scale };
    const b = { x: second.x * scale, y: second.y * scale };
    for (const [index, point] of [a, b].entries()) {
      const towardLand = index === 0 ? -1 : 1;
      this.decorations.push(
        this.scene.add
          .image(
            point.x + towardLand * 27,
            point.y - 17,
            ALPINE_ART.station,
            index,
          )
          .setOrigin(0.5, 0.62)
          .setDisplaySize(100, 100)
          .setDepth(point.y - 9),
        this.scene.add
          .image(point.x, point.y - 22, ALPINE_ART.tower)
          .setOrigin(0.5, 0.77)
          .setDisplaySize(57, 72)
          .setDepth(point.y - 12),
        this.scene.add
          .text(point.x, point.y + 26, index === 0 ? "LIFT A" : "LIFT B", {
            fontFamily: "Barlow Condensed, sans-serif",
            fontSize: "13px",
            fontStyle: "bold",
            color: "#f9f6ea",
            backgroundColor: "#253640",
            padding: { x: 5, y: 2 },
          })
          .setOrigin(0.5)
          .setDepth(2501),
      );
    }
    // Parallel lines graphically mate with the attachment on top of the cabin.
    const g = this.infrastructure;
    for (const [offset, color] of [
      [-2.4, 0x253743],
      [2.4, 0x4c616a],
    ] as const) {
      g.lineStyle(1.45, color, 0.88);
      g.beginPath();
      for (let i = 0; i <= 36; i++) {
        const t = i / 36,
          p = suspended(groundPoint(a, b, t), t);
        if (i === 0) g.moveTo(p.x, p.y + offset);
        else g.lineTo(p.x, p.y + offset);
      }
      g.strokePath();
    }
    this.cabin = this.scene.add
      .image(0, 0, ALPINE_ART.gondola)
      .setOrigin(0.5, 0.25)
      .setDisplaySize(GONDOLA_SIZE, GONDOLA_SIZE)
      .setDepth(2502);
    const point = suspended(a, 0);
    this.cabin.setPosition(point.x, point.y);
  }

  /**
   * The stations and towers, which stand for good, for the fog's blurred
   * copy of the terrain (#358); the moving cabin is left out.
   */
  standingImages(): Phaser.GameObjects.Image[] {
    return this.decorations.filter(
      (o): o is Phaser.GameObjects.Image => o.type === "Image",
    );
  }

  render(state: GameState, interpolation: number, reduced: boolean): void {
    const stations = state.map.cableCar?.stations;
    if (!stations || !this.cabin) return;
    const car = state.cableCar;
    const station = car?.station ?? 0;
    const journey = car?.journey;
    const tick = state.tick + (reduced ? 0 : interpolation);
    const elapsed = journey
      ? Math.max(
          0,
          Math.min(
            1,
            (tick - journey.startedAt) /
              (journey.arrivesAt - journey.startedAt),
          ),
        )
      : 0;
    const t = station === 0 ? elapsed : 1 - elapsed;
    const world = groundPoint(stations[0], stations[1], t);
    const p = { x: world.x * scale, y: world.y * scale };
    const position = suspended(p, t);
    const sway =
      !journey || reduced
        ? 0
        : Math.sin(elapsed * Math.PI * 4) * 0.027 * Math.sin(elapsed * Math.PI);
    // Keep the player's transit visible without lifting the shroud from the
    // terrain, station, or any opponent riding the same public route.
    const ownPassengers = journey?.passengers.some((unit) => unit.owner === 0);
    this.cabin
      .setPosition(position.x, position.y)
      .setRotation(sway)
      .setDepth(ownPassengers ? SHROUD_DEPTH + 1 : 2502);
    this.shadow
      .clear()
      .fillStyle(0x152c40, 0.18)
      .fillEllipse(p.x + 10, p.y + 5, 25, 12);
    this.reflections.clear();
    if (reduced) return;
    const g = this.reflections;
    const spring = { x: 20.1 * TILE, y: 9.7 * TILE };
    for (let i = 0; i < 4; i++) {
      // Snowmelt fans out where it enters the lake from the north.
      const phase = (((tick / 40 + i / 4) % 1) + 1) % 1;
      const y = spring.y + phase * 1.5 * TILE;
      if (
        !alpineLake(
          state.map,
          Math.floor(spring.x / TILE),
          Math.floor(y / TILE),
        )
      )
        continue;
      g.lineStyle(0.8, 0xc2f6e9, 0.55 * (1 - phase));
      g.strokeEllipse(
        spring.x * scale,
        y * scale,
        9 + phase * 40,
        2 + phase * 7,
      );
    }
  }
}
