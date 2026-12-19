import { freezeAimRing } from "../input/freeze-shot";
import { drawFreezeEffects } from "./freeze-effects";
import { drawLingeringFlames } from "./flame-effects";
import { ownSelection } from "../input/own-selection";
import { GarrisonRenderer } from "./garrisons";
import { PontoonRenderer } from "./pontoons";
import type Phaser from "phaser";
import type { BattlefieldInput } from "../input/BattlefieldInput";
import { drawnMap, observed, setSelection, view } from "../game/session";
import { tacticalMarkers } from "../game/tactical-markers";
import { createEntityTextures, createGround } from "../art";
import type { PreviousPosition } from "./sentinel-stride";
import { HealthOverlay } from "./HealthOverlay";
import { PinOverlay } from "./pins";
import { EntityRenderer } from "./EntityRenderer";
import { EffectsRenderer } from "./EffectsRenderer";
import { DecalRenderer } from "./DecalRenderer";
import { WakeRenderer } from "./wakes";
import { DeliveryEffects } from "./DeliveryEffects";
import { SmokeTracker, drawSmoke } from "./smoke";
import { RallyRenderer } from "./RallyRenderer";
import { drawAmbushes } from "./ambush";
import { drawMines } from "./mines";
import { drawTrenchPreview, drawTrenches } from "./trenches";
import { drawSupplyDrop } from "./supply-drop";
import { SalvageRenderer } from "./salvage";
import { drawAirstrikes } from "./airstrikes";
import { drawStorms } from "./storms";
import { drawHullMarkers } from "./hull-markers";
import { drawSmokeScreens } from "./smoke-screens";
import { drawIronCurtains } from "./iron-curtain";
import { RainOverlay } from "./rain";
import { drawBaseBlasts } from "./base-blast";
import { DroneSprites } from "./drones";
import { ReconSprites } from "./recons";
import { planningRecon } from "../input/recon";
import { TerrainRenderer } from "./TerrainRenderer";
import { AlpineTransit } from "./AlpineTransit";
import { ShroudRenderer } from "./ShroudRenderer";
import { RememberedBuildings } from "./RememberedBuildings";
import { TerritoryRenderer } from "./TerritoryRenderer";
import { ObjectiveRenderer } from "./ObjectiveRenderer";
import { SceneryRenderer, drawnScenery, scenerySmoke } from "./scenery";
import { drawPlacementPreview } from "./buildings";
import { hoveredTile, placingBuilding } from "../input/building";
import { hoveredClearTile, targetingClearObstacle } from "../input/clearing";
import { isClearableTile, sightOf } from "@bac/simulation";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";
import { drawTunnels, drawTunnelPreview } from "./tunnels";
import { drawLineDeploymentPreview } from "./line-preview";
import { activeLinePreview } from "../input/line-deploy";
import { targetingAirstrike } from "../input/airstrike";
import { targetingStorm } from "../input/storm";
import {
  hoveredTrenchTile,
  targetingTrench,
  trenchMode,
} from "../input/trench";
import { targetingDrone } from "../input/drone";
import { settings } from "../settings";
import {
  drawEnemyHoverRing,
  drawRangeRings,
  enemyHoverRangeRing,
  rangeRings,
  rangeRingsHidden,
} from "./range-rings";
import { StimOverlay } from "./stim-overlay";
export class BattlefieldRenderer {
  private ground: ReturnType<typeof createGround>;
  private readonly overlays: Phaser.GameObjects.Graphics;
  /** Drawn on the ground, under units and terrain objects (heal auras). */
  private readonly groundMarks: Phaser.GameObjects.Graphics;
  readonly entities: EntityRenderer;
  private readonly health: HealthOverlay;
  private readonly pins: PinOverlay;
  private readonly terrain: TerrainRenderer;
  private readonly shroud: ShroudRenderer;
  private readonly territory: TerritoryRenderer;
  private readonly objectives: ObjectiveRenderer;
  private readonly alpine: AlpineTransit;
  private readonly effects = new EffectsRenderer();
  private readonly decals = new DecalRenderer();
  private readonly wakes = new WakeRenderer();
  private readonly deliveries: DeliveryEffects;
  private readonly stim: StimOverlay;
  private readonly smoke = new SmokeTracker();
  private readonly rally = new RallyRenderer();
  private readonly rain: RainOverlay;
  private readonly drones: DroneSprites;
  private readonly recons: ReconSprites;
  private readonly scenery: SceneryRenderer;
  readonly remembered: RememberedBuildings;
  private readonly garrisons: GarrisonRenderer;
  private readonly pontoons = new PontoonRenderer();
  private readonly salvage: SalvageRenderer;
  constructor(private readonly scene: Phaser.Scene) {
    createEntityTextures(scene);
    this.ground = createGround(scene, drawnMap(view.state), view.state.seed);
    this.terrain = new TerrainRenderer(
      scene,
      drawnMap(view.state),
      view.state.seed,
    );
    this.alpine = new AlpineTransit(scene, view.state.map);
    // The fog's blurred copy shows the ground and what stands on it for good.
    this.shroud = new ShroudRenderer(scene, () => ({
      ground: this.ground.image,
      standing: [
        ...this.terrain.images(),
        ...this.alpine.standingImages(),
        ...this.scenery.allImages(),
      ],
    }));
    this.remembered = new RememberedBuildings(scene);
    this.territory = new TerritoryRenderer(scene);
    this.objectives = new ObjectiveRenderer(scene);
    this.overlays = scene.add.graphics().setDepth(10000);
    this.groundMarks = scene.add.graphics().setDepth(-0.5);
    this.scenery = new SceneryRenderer(scene);
    this.garrisons = new GarrisonRenderer(scene);
    this.entities = new EntityRenderer(scene);
    this.deliveries = new DeliveryEffects(scene);
    this.stim = new StimOverlay(scene);
    this.health = new HealthOverlay(scene);
    this.pins = new PinOverlay(scene);
    this.rain = new RainOverlay(scene);
    this.salvage = new SalvageRenderer(scene);
    this.drones = new DroneSprites(scene);
    this.recons = new ReconSprites(scene);
  }
  render(
    previousPositions: ReadonlyMap<number, PreviousPosition>,
    interpolation: number,
    feedback: Pick<BattlefieldInput, "box" | "marker" | "hoveredEnemy">,
  ): void {
    // Only what the player sees now is drawn, besides the public terrain and
    // remembered buildings; see `observed` (#358).
    const state = observed(),
      g = this.overlays;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    g.clear();
    this.groundMarks.clear();
    // Persistent battle scars & movement wakes sit on the ground under units,
    // trenches, selection rings, and Fog of War (#523).
    this.decals.render(state, this.groundMarks, reduced);
    this.wakes.render(state, previousPositions, this.groundMarks, reduced);
    // Scenery is part of the ground, under every mark and unit (#315).
    this.scenery.render(state);
    this.pontoons.render(this.groundMarks, g, state);
    this.garrisons.render(g, state);
    setSelection(ownSelection(view.selected, state.entities));
    // Smoke goes first, so team, selection and target markers stay on top.
    this.smoke.update(state);
    drawSmoke(
      g,
      this.groundMarks,
      [
        ...this.smoke.active(),
        // The scenery's ambient smoke only where it can be seen.
        ...scenerySmoke(
          drawnScenery().filter(
            (p) => sightOf(state, 0)[p.tileY * state.map.width + p.tileX] === 1,
          ),
          state.tick,
        ),
      ],
      state.tick,
      reduced,
    );
    this.entities.render(
      state,
      view.selected,
      previousPositions,
      interpolation,
      g,
      this.groundMarks,
      reduced,
    );
    this.terrain.render(state);
    this.territory.hide();
    this.objectives.render(state, placingBuilding() ?? null, reduced);
    this.alpine.render(state, interpolation, reduced);
    this.shroud.render(state);
    this.remembered.render(state);
    this.salvage.render(state, this.groundMarks, g);
    for (const deposit of state.map.deposits) {
      if (deposit.salvage) continue;
      const x = deposit.x * scale,
        y = deposit.y * scale;
      const rich = deposit.tier === "rich";
      g.fillStyle(0x18251b, 0.8);
      g.fillRect(x - 23, y + 35, 46, 3);
      g.fillStyle(deposit.amount > 0 ? (rich ? 0xc084fc : 0xc3d78e) : 0x74846c);
      const ratio = Math.min(
        1,
        deposit.amount / (deposit.id < 3 ? 9000 : 10000),
      );
      g.fillRect(x - 23, y + 35, 46 * ratio, 3);
      if (rich) {
        // Distinct violet diamond emblem beside the reserve bar (non-color cue, #300).
        const dx = x - 29,
          dy = y + 36.5,
          r = 4;
        g.fillStyle(deposit.amount > 0 ? 0xc084fc : 0x74846c, 0.95);
        g.fillPoints(
          [
            { x: dx, y: dy - r },
            { x: dx + r, y: dy },
            { x: dx, y: dy + r },
            { x: dx - r, y: dy },
          ] as Phaser.Math.Vector2[],
          true,
        );
        g.lineStyle(1, 0x18251b, 0.9);
        g.strokePoints(
          [
            { x: dx, y: dy - r },
            { x: dx + r, y: dy },
            { x: dx, y: dy + r },
            { x: dx - r, y: dy },
          ] as Phaser.Math.Vector2[],
          true,
        );
      }
    }
    drawTrenches(this.groundMarks, state.trenches);
    drawMines(g, state.mines);
    drawTunnels(g, state, view.selected);
    drawTunnelPreview(g, state);
    drawSupplyDrop(g, state);
    drawAmbushes(g, state, view.selected);
    const placing = placingBuilding();
    const trenching = targetingTrench();
    if (placing) drawPlacementPreview(g, state, placing, hoveredTile());
    if (trenching !== undefined)
      drawTrenchPreview(g, state, trenching, hoveredTrenchTile(), trenchMode());
    if (targetingClearObstacle()) {
      const hover = hoveredClearTile();
      if (hover) {
        const valid = isClearableTile(view.state, hover.tileX, hover.tileY, 0);
        const px = hover.tileX * TILE_PIXELS;
        const py = hover.tileY * TILE_PIXELS;
        g.fillStyle(valid ? 0x82e09b : 0xf0786c, 0.25);
        g.fillRect(px, py, TILE_PIXELS, TILE_PIXELS);
        g.lineStyle(2, valid ? 0x9cf0b2 : 0xf78c80, 0.9);
        g.strokeRect(px + 1, py + 1, TILE_PIXELS - 2, TILE_PIXELS - 2);
      }
    }
    const showAttackRangeRings = settings().showAttackRangeRings;
    drawRangeRings(
      g,
      rangeRings(
        state.entities.filter((e) => view.selected.includes(e.id)),
        {
          // Each ring kind keeps its own mode predicate: friendly rings also
          // hide while trench aiming, while an observed enemy's hover ring
          // does not (#181).
          hidden: rangeRingsHidden(
            showAttackRangeRings,
            !!placing ||
              targetingAirstrike() ||
              targetingDrone() ||
              planningRecon() ||
              trenching !== undefined ||
              targetingStorm(),
          ),
          position: (e) => {
            const previous = previousPositions.get(e.id) ?? e;
            return {
              x: previous.x + (e.x - previous.x) * interpolation,
              y: previous.y + (e.y - previous.y) * interpolation,
            };
          },
        },
      ),
    );
    drawEnemyHoverRing(
      g,
      enemyHoverRangeRing(feedback.hoveredEnemy(), {
        hidden: rangeRingsHidden(
          showAttackRangeRings,
          !!placing ||
            targetingAirstrike() ||
            targetingDrone() ||
            planningRecon(),
        ),
        position: (e) => {
          const previous = previousPositions.get(e.id) ?? e;
          return {
            x: previous.x + (e.x - previous.x) * interpolation,
            y: previous.y + (e.y - previous.y) * interpolation,
          };
        },
      }),
    );
    this.rally.render(g);
    const linePreview = activeLinePreview();
    if (linePreview) drawLineDeploymentPreview(g, state, linePreview, reduced);
    // Personal tactical flags use simulation positions, so they stay
    // anchored to the map as the camera moves or zooms.
    for (const marker of tacticalMarkers.markers) {
      const x = marker.x * scale;
      const y = marker.y * scale;

      g.fillStyle(0x18251b, 0.55);
      g.fillEllipse(x - 4, y + 9, 13, 5);
      g.lineStyle(2.5, 0x1c281d, 1);
      g.lineBetween(x - 4, y + 9, x - 4, y - 11);
      g.lineStyle(1.5, 0xf6d16d, 1);
      g.lineBetween(x - 4, y + 9, x - 4, y - 11);
      g.fillStyle(0xf6d16d, 1);
      g.fillTriangle(x - 4, y - 11, x + 10, y - 7, x - 4, y - 3);
      g.lineStyle(1, 0x1c281d, 1);
      g.strokeTriangle(x - 4, y - 11, x + 10, y - 7, x - 4, y - 3);
    }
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
    this.health.render(state, previousPositions, interpolation, g);
    this.pins.render(state, previousPositions, interpolation, g);
    drawHullMarkers(
      state,
      previousPositions,
      interpolation,
      g,
      1 / this.scene.cameras.main.zoom,
    );
    this.effects.render(state, g, interpolation);
    drawFreezeEffects(state, previousPositions, interpolation, g);
    const freezeRing = freezeAimRing(state.entities);
    if (freezeRing) {
      g.lineStyle(2, 0x80eaff, 0.85);
      g.strokeCircle(
        freezeRing.x * scale,
        freezeRing.y * scale,
        freezeRing.range * scale,
      );
    }
    drawLingeringFlames(state, previousPositions, interpolation, g);
    this.deliveries.render(state, g, interpolation);
    this.stim.render(state, g);
    drawAirstrikes(g, state, interpolation);
    drawStorms(g, state);
    drawSmokeScreens(g, state, state.tick + interpolation);
    drawIronCurtains(g);
    this.rain.render(state, state.tick + interpolation);
    drawBaseBlasts(
      g,
      this.groundMarks,
      state,
      state.tick + interpolation,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    this.drones.render(g, state, interpolation);
    this.recons.render(g, state, interpolation);
  }
  private rebuildTerrain(): void {
    this.ground.destroy();
    this.scene.textures.remove("battlefield");
    this.ground = createGround(
      this.scene,
      drawnMap(view.state),
      view.state.seed,
    );
    this.terrain.reset(drawnMap(view.state), view.state.seed);
    this.terrain.render(observed());
    // The fog's blurred copy is redrawn in the new style on the next frame.
    this.shroud.reset();
  }

  reset(): void {
    this.entities.reset();
    this.drones.reset();
    this.remembered.reset();
    this.recons.reset();
    this.shroud.reset();
    this.territory.reset();
    this.objectives.reset();
    this.health.reset();
    this.pins.reset();
    this.effects.reset();
    this.decals.reset();
    this.wakes.reset();
    this.deliveries.reset();
    this.stim.reset();
    this.smoke.reset();
    this.scenery.reset();
    this.garrisons.reset();
    this.salvage.reset();
    this.rebuildTerrain();
    this.alpine.reset(view.state.map);
    this.rain.reset();
  }
}
