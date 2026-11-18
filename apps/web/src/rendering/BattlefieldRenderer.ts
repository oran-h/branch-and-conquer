import type Phaser from "phaser";
import type { Point } from "@bac/shared";
import type { BattlefieldInput } from "../input/BattlefieldInput";
import { view } from "../game/session";
import { createEntityTextures, createGround } from "../art";
import { EntityRenderer } from "./EntityRenderer";
import { EffectsRenderer } from "./EffectsRenderer";
import { RallyRenderer } from "./RallyRenderer";
import { drawMines } from "./mines";
import { drawAirstrikes } from "./airstrikes";
import { TerrainRenderer } from "./TerrainRenderer";
import { drawPlacementPreview } from "./buildings";
import { hoveredTile, placingBuilding } from "../input/building";
import { WORLD_TO_SCREEN as scale } from "./metrics";
export class BattlefieldRenderer {
  private ground: Phaser.GameObjects.Image;
  private readonly overlays: Phaser.GameObjects.Graphics;
  /** Drawn on the ground, under units and terrain objects (heal auras). */
  private readonly groundMarks: Phaser.GameObjects.Graphics;
  private readonly entities: EntityRenderer;
  private readonly terrain: TerrainRenderer;
  private readonly effects = new EffectsRenderer();
  private readonly rally = new RallyRenderer();
  constructor(private readonly scene: Phaser.Scene) {
    createEntityTextures(scene);
    createGround(scene, view.state.map, view.state.seed);
    this.ground = scene.add
      .image(0, 0, "battlefield")
      .setOrigin(0)
      .setDepth(-1);
    this.terrain = new TerrainRenderer(scene, view.state.map, view.state.seed);
    this.overlays = scene.add.graphics().setDepth(10000);
    this.groundMarks = scene.add.graphics().setDepth(-0.5);
    this.entities = new EntityRenderer(scene);
  }
  render(
    previousPositions: ReadonlyMap<number, Point>,
    interpolation: number,
    feedback: Pick<BattlefieldInput, "box" | "marker">,
  ): void {
    const state = view.state,
      g = this.overlays;
    g.clear();
    this.groundMarks.clear();
    view.selected = view.selected.filter((id) =>
      state.entities.some((e) => e.id === id),
    );
    this.entities.render(
      state,
      view.selected,
      previousPositions,
      interpolation,
      g,
      this.groundMarks,
    );
    this.terrain.render(state);
    for (const deposit of state.map.deposits) {
      const x = deposit.x * scale,
        y = deposit.y * scale;
      g.fillStyle(0x18251b, 0.8);
      g.fillRect(x - 23, y + 35, 46, 3);
      g.fillStyle(deposit.amount > 0 ? 0xc3d78e : 0x74846c);
      g.fillRect(
        x - 23,
        y + 35,
        (46 * deposit.amount) / (deposit.id < 3 ? 9000 : 7000),
        3,
      );
    }
    drawMines(g, state);
    const placing = placingBuilding();
    if (placing) drawPlacementPreview(g, state, placing, hoveredTile());
    this.rally.render(g);
    if (feedback.box) {
      g.fillStyle(0xbad787, 0.12);
      g.fillRect(
        feedback.box.x,
        feedback.box.y,
        feedback.box.width,
        feedback.box.height,
      );
      g.lineStyle(1, 0xc8df9b, 0.9);
      g.strokeRect(
        feedback.box.x,
        feedback.box.y,
        feedback.box.width,
        feedback.box.height,
      );
    }
    if (feedback.marker && state.tick - feedback.marker.tick < 16) {
      const age = (state.tick - feedback.marker.tick) / 16;
      g.lineStyle(1.5, 0xcde79b, 1 - age);
      g.strokeCircle(feedback.marker.x, feedback.marker.y, 9 + age * 12);
      g.lineBetween(
        feedback.marker.x - 4,
        feedback.marker.y,
        feedback.marker.x + 4,
        feedback.marker.y,
      );
      g.lineBetween(
        feedback.marker.x,
        feedback.marker.y - 4,
        feedback.marker.x,
        feedback.marker.y + 4,
      );
    }
    this.effects.render(state, g);
    drawAirstrikes(g, state, interpolation);
  }
  reset(): void {
    this.entities.reset();
    this.effects.reset();
    this.ground.destroy();
    this.scene.textures.remove("battlefield");
    createGround(this.scene, view.state.map, view.state.seed);
    this.ground = this.scene.add
      .image(0, 0, "battlefield")
      .setOrigin(0)
      .setDepth(-1);
    this.terrain.reset(view.state.map, view.state.seed);
  }
}
