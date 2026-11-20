import Phaser from "phaser";
import { createGame } from "@bac/simulation";
import { BattlefieldRenderer } from "../rendering/BattlefieldRenderer";
import { BattlefieldInput } from "../input/BattlefieldInput";
import { BattlefieldCamera } from "../camera/BattlefieldCamera";
import * as selection from "../input/selection";
import { clearControlGroups } from "../input/control-groups";
import { jumpToHeadquarters } from "../input/view-return";
import { usesArrowKeys } from "../input/focused-control";
import { sound } from "../audio";
import { MatchLoop, type StepResult } from "./MatchLoop";
import { view } from "./session";
import { GAME_SPEED_FACTORS, settings } from "../settings";
import { preloadSurface } from "../art/battlefield-surface";
import { preloadSheets } from "../art/units3d";
import { resetDiagnostics } from "../diagnostics";
import { WORLD_TO_SCREEN } from "../rendering/metrics";
import type { Point } from "@bac/shared";
export class BattleScene extends Phaser.Scene {
  private markReady!: () => void;
  readonly ready = new Promise<void>((resolve) => {
    this.markReady = resolve;
  });
  private battlefieldRenderer!: BattlefieldRenderer;
  private controls!: BattlefieldInput;
  private cameraController!: BattlefieldCamera;
  private readonly loop = new MatchLoop();
  constructor() {
    super("battlefield");
  }
  preload(): void {
    preloadSheets(this);
    preloadSurface(this);
  }
  create(): void {
    this.battlefieldRenderer = new BattlefieldRenderer(this);
    this.cameraController = new BattlefieldCamera(this);
    this.cameraController.reset();
    this.scale.on("resize", () => this.cameraController.resize());
    this.controls = new BattlefieldInput(this, this.cameraController);
    this.markReady();
  }
  get camera(): BattlefieldCamera {
    return this.cameraController;
  }
  focusHeadquarters(): void {
    this.cameraController.focusHeadquarters();
  }
  /** Flashes an order ping on the battlefield at the given simulation coordinates. */
  markOrder(destination: Point): void {
    if (!this.controls) return;
    this.controls.marker = {
      x: destination.x * WORLD_TO_SCREEN,
      y: destination.y * WORLD_TO_SCREEN,
      tick: view.state.tick,
    };
  }
  selectedUnits() {
    return selection.selectedUnits();
  }
  stopSelected(): void {
    selection.stopSelected();
  }
  selectArmy(): void {
    selection.selectArmy();
  }
  selectHeadquarters(): void {
    if (!view.inspectingResult) selection.selectHeadquarters();
    jumpToHeadquarters(this.cameraController);
  }
  /** Development test hook: advances the match by exact ticks. */
  stepTicks(count: number): StepResult {
    return this.loop.stepTicks(count);
  }
  start(): void {
    view.started = true;
    view.paused = false;
    view.message = "Harvest. Reinforce. Destroy the enemy headquarters.";
    sound("order");
  }
  restart(): void {
    this.reset();
    this.start();
  }
  /** Discards the current match and waits on the main menu. */
  returnToMenu(): void {
    this.reset();
    view.started = false;
    view.message = "Ready to take the field.";
  }
  private reset(): void {
    view.inspectingResult = false;
    view.state = createGame();
    view.selected = [];
    clearControlGroups();
    view.paused = false;
    view.attackMode = false;
    view.patrolMode = false;
    this.loop.reset();
    resetDiagnostics();
    this.controls.reset();
    this.battlefieldRenderer.reset();
    this.cameraController.reset();
  }
  update(_time: number, delta: number): void {
    this.cameraController?.remember();
    if (
      !this.battlefieldRenderer ||
      !this.loop.advance(delta, GAME_SPEED_FACTORS[settings().gameSpeed])
    )
      return;
    if (
      view.inspectingResult ||
      (view.started && !view.paused && view.state.outcome === "playing")
    )
      this.cameraController.pan(
        this.controls.keys,
        delta,
        !usesArrowKeys(document.activeElement),
      );
    this.controls.updatePlacement();
    this.battlefieldRenderer.render(
      this.loop.previousPositions,
      this.loop.interpolation,
      this.controls,
    );
  }
}
