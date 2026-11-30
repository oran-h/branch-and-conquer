import {
  cancelFreezeShot,
  fireFreezeShotAt,
  targetingFreezeShot,
} from "./freeze-shot";
import Phaser from "phaser";
import { TILE, type Point } from "@bac/shared";
import {
  canAttack,
  DEFINITIONS,
  isHarvester,
  transportAvailableInMode,
} from "@bac/content";
import {
  canEnterRepairDepot,
  distance,
  isBuilding,
  isClearableTile,
  isUnit,
} from "@bac/simulation";
import {
  buildFromShortcut,
  cancelPlacement,
  handlePlacementClick,
  placingBuilding,
  updatePlacementHover,
} from "./building";
import {
  cancelClearObstacle,
  handleClearClick,
  targetingClearObstacle,
  toggleClearObstacle,
  updateClearHover,
} from "./clearing";
import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import {
  cancelTunnelPlacement,
  handleTunnelPlacementClick,
  placingTunnel,
  updateTunnelHover,
} from "./tunnels";
import { view, issue, observed, togglePause } from "../game/session";
import { tacticalMarkers } from "../game/tactical-markers";
import { onSilhouette } from "../art/units3d";
import { altitudeOf } from "../art/presentation";
import { pickAt } from "./pick";
import { planEnemyClick } from "./attack-orders";
import { sound } from "../audio";
import { WORLD_TO_SCREEN as scale } from "../rendering/metrics";
import {
  holdSelected,
  selectArmy,
  selectIdleCombatUnits,
  selectedUnits,
  stopSelected,
} from "./selection";
import { toggleSelectedUnit } from "./selection-toggle";
import { issueGroundOrder } from "./ground-order";
import { engineersToCapture } from "./capture";
import { thievesToInfiltrate } from "./infiltrate";
import { focusedControl, isUsable, usesArrowKeys } from "./focused-control";
import { toggleAttackMove } from "./attack-move";
import {
  cancelAmbushTargeting,
  handleAmbushClick,
  targetingAmbush,
  updateAmbushHover,
} from "./ambush";
import { handlePatrolClick } from "./patrol";
import { applyWheel } from "../camera/wheel-zoom";
import {
  goToHeadquarters,
  jumpToGroup,
  returnToPreviousView,
} from "./view-return";
import {
  isTextEntryTarget,
  KeyPressGuard,
  battlefieldShortcut,
  selectArmyShortcutAllowed,
} from "./action-shortcuts";
import { produceFromShortcut, resetProductionBatch } from "./production";
import { cancelStorm, handleStormClick, targetingStorm } from "./storm";
import { cancelSmoke, handleSmokeClick, targetingSmoke } from "./smoke";
import {
  cancelIronCurtain,
  handleIronCurtainClick,
  targetingIronCurtain,
} from "./iron-curtain";
import { useCamouflage } from "../ui/camouflage-button";
import { useScatter } from "../ui/scatter-button";
import { handleCableCarClick } from "./cable-car";
import {
  assignControlGroup,
  controlGroupSlot,
  forgetGroupPress,
  keyResetsGroupPress,
  recallControlGroup,
} from "./control-groups";
import {
  cancelAirstrike,
  handleAirstrikeClick,
  targetingAirstrike,
} from "./airstrike";
import {
  cancelTrench,
  handleTrenchClick,
  targetingTrench,
  trenchMode,
  updateTrenchHover,
} from "./trench";
import { cancelDrone, handleDroneClick, targetingDrone } from "./drone";
import { settings } from "../settings";
import {
  beginRightDragLineDeploy,
  cancelLineDeploy,
  draggingLineDeploy,
  finishRightDragLineDeploy,
  handleLineDeployClick,
  LINE_DRAG_THRESHOLD_PX,
  lineDeployPhase,
  targetingLineDeploy,
  toggleLineDeploy,
  updateLineDeployHover,
} from "./line-deploy";
import {
  abandonCategoryRally,
  cancelCategoryRally,
  handleCategoryRallyClick,
  targetingCategoryRally,
} from "./category-rally";
import {
  cancelRecon,
  confirmRecon,
  handleReconClick,
  planningRecon,
  undoReconWaypoint,
} from "./recon";
import {
  completesDoubleClick,
  rememberUnitClick,
  type UnitClick,
} from "./double-click";

const EDGE_SCROLL_MARGIN = 14;
export class BattlefieldInput {
  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  pointerStart: {
    x: number;
    y: number;
    world: Point;
    button: number;
  } | null = null;
  box: { x: number; y: number; width: number; height: number } | null = null;
  marker: { x: number; y: number; tick: number } | null = null;
  private lastUnitClick: UnitClick | null = null;
  private pointerClient: { x: number; y: number } | undefined;
  /**
   * A drag that pans the camera: the middle button, or Alt + the primary
   * button for trackpads (#557). `buttons` is the held-button mask that
   * keeps it going.
   */
  private middlePan: { x: number; y: number; buttons: number } | null = null;
  private readonly placementMatrix =
    new Phaser.GameObjects.Components.TransformMatrix();
  /**
   * Phaser re-dispatches every queued key event on each key press or release
   * until its next frame, so one physical press can arrive more than once.
   */
  private readonly keyGuard = new KeyPressGuard();
  /**
   * Separate from `keyGuard`, which other keys' handlers already use: Phaser
   * can deliver an earlier key's event again, and a second delivery of it
   * must not start a group's double press over (#438).
   */
  private readonly groupPressGuard = new KeyPressGuard();
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly camera: BattlefieldCamera,
    private readonly spriteFor: (
      id: number,
    ) => Phaser.GameObjects.Image | undefined,
  ) {
    this.bind();
  }
  private bind(): void {
    const trackPointer = (event: PointerEvent) => {
      this.pointerClient = { x: event.clientX, y: event.clientY };
    };
    const clearPointer = () => {
      this.pointerClient = undefined;
      this.stopMiddlePan();
    };
    const blockMiddleAutoscroll = (event: MouseEvent) => {
      if (event.button === 1 && event.target === this.scene.game.canvas)
        event.preventDefault();
    };
    const interruptClick = (event: PointerEvent) => {
      if (event.button !== 0 || event.target !== this.scene.game.canvas)
        this.lastUnitClick = null;
    };
    // The arrow keys are not captured, so a focused radio group or slider
    // still gets them; anywhere else they pan the camera and must not scroll.
    // This runs after Phaser's own window listener, which ignores a key event
    // that is already prevented. Like a capture, it leaves modified presses
    // (such as Alt + Left) to the browser.
    const blockArrowScroll = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.shiftKey || event.metaKey)
        return;
      if (event.key.startsWith("Arrow") && !usesArrowKeys(event.target))
        event.preventDefault();
    };
    window.addEventListener("pointerdown", interruptClick, true);
    window.addEventListener("mousedown", blockMiddleAutoscroll);
    window.addEventListener("keydown", blockArrowScroll);
    window.addEventListener("pointermove", trackPointer);
    window.addEventListener("blur", clearPointer);
    document.documentElement.addEventListener("pointerleave", clearPointer);
    // A pan ends when the pointer leaves the battlefield (#557), so it never
    // sticks while the button is released over the sidebar.
    const endPan = () => this.stopMiddlePan();
    this.scene.game.canvas.addEventListener("pointerleave", endPan);
    this.scene.game.canvas.addEventListener("pointercancel", endPan);
    this.scene.events.once("shutdown", () => {
      this.stopMiddlePan();
      window.removeEventListener("pointerdown", interruptClick, true);
      window.removeEventListener("mousedown", blockMiddleAutoscroll);
      window.removeEventListener("keydown", blockArrowScroll);
      window.removeEventListener("pointermove", trackPointer);
      window.removeEventListener("blur", clearPointer);
      this.scene.game.canvas.removeEventListener("pointerleave", endPan);
      this.scene.game.canvas.removeEventListener("pointercancel", endPan);
      document.documentElement.removeEventListener(
        "pointerleave",
        clearPointer,
      );
    });
    this.scene.input.mouse?.disableContextMenu();
    // Space is deliberately not a Phaser Key: a Key captures it, so a focused
    // button or dialog could never receive it, and a Key also hides held-key
    // repeats from the handler below, which must prevent each one's scroll.
    // The arrow keys are Keys without capture, so a focused form field still
    // receives them; blockArrowScroll prevents their scroll everywhere else.
    this.keys = {
      ...this.scene.input.keyboard!.addKeys("W,A,S,D,ESC,Q,H,F"),
      ...this.scene.input.keyboard!.addKeys("UP,DOWN,LEFT,RIGHT", false),
    } as Record<string, Phaser.Input.Keyboard.Key>;
    this.scene.input.keyboard!.on("keydown-SPACE", (event: KeyboardEvent) => {
      // Decide each press once. Phaser may deliver it again later in the frame,
      // after a native activation has hidden or closed the control it targeted.
      if (!this.firstDelivery(event)) return;
      // An enabled, visible focused button, summary or dialog handles Space itself.
      const control = focusedControl(event.target);
      if (control && isUsable(control)) return;
      event.preventDefault();
      // A hidden or disabled control has not lost focus yet: release it, and
      // count the press as the page's.
      if (control) (event.target as HTMLElement).blur();
      if (event.repeat) return;
      togglePause();
    });
    // The letter keys below act on the battlefield only. While a dropdown,
    // text field or dialog has focus, the key belongs to that control (#620).
    this.scene.input.keyboard!.on("keydown-E", (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target)) return;
      if (event.repeat || !this.firstDelivery(event)) return;
      if (view.state.outcome === "playing") toggleAttackMove();
    });
    this.scene.input.keyboard!.on("keydown-X", (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat || !this.firstDelivery(event)) return;
      cancelAmbushTargeting();
      if (event.shiftKey) {
        if (view.state.outcome === "playing") holdSelected();
      } else {
        stopSelected();
      }
    });
    this.scene.input.keyboard!.on("keydown-L", (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement)?.closest?.("dialog,input,textarea"))
        return;
      if (event.repeat || !this.firstDelivery(event)) return;
      if (view.state.outcome === "playing") toggleLineDeploy();
    });
    this.scene.input.keyboard!.on("keydown-H", (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target)) return;
      // A second delivery of the same press would jump home again after B and
      // save a new bookmark. (As a Key, H already hides held-key repeats;
      // the repeat check keeps that if it stops being one.)
      if (event.repeat || !this.firstDelivery(event)) return;
      goToHeadquarters(this.camera);
    });
    this.scene.input.keyboard!.on("keydown-B", (event: KeyboardEvent) => {
      if (isTextEntryTarget(event.target)) return;
      // Leave Ctrl/Cmd/Alt + B to the browser, as control groups do.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // A second delivery of the same press would report "no view" right after returning.
      if (event.repeat || !this.firstDelivery(event)) return;
      returnToPreviousView(this.camera);
    });
    // Recon route planning (#370): Enter launches, Backspace removes the
    // last waypoint, so the whole route can be finished from the keyboard.
    this.scene.input.keyboard!.on("keydown-ENTER", (event: KeyboardEvent) => {
      if (!this.firstDelivery(event) || !planningRecon()) return;
      event.preventDefault();
      confirmRecon();
    });
    this.scene.input.keyboard!.on(
      "keydown-BACKSPACE",
      (event: KeyboardEvent) => {
        if (!this.firstDelivery(event) || !planningRecon()) return;
        event.preventDefault();
        undoReconWaypoint();
      },
    );
    this.scene.input.keyboard!.on("keydown-ESC", (event: KeyboardEvent) => {
      // A repeated delivery must not clear a group selected just afterwards.
      if (!this.firstDelivery(event) || view.state.outcome !== "playing")
        return;
      if (cancelFreezeShot()) return;
      if (targetingAmbush()) {
        cancelAmbushTargeting();
        view.message = "Ambush targeting cancelled.";
        return;
      }
      if (tacticalMarkers.isPlacing) {
        tacticalMarkers.cancelPlacement();
        view.message = "Marker placement cancelled.";
        return;
      }
      if (targetingAirstrike()) {
        cancelAirstrike();
        view.message = "Airstrike cancelled.";
        return;
      }
      if (targetingStorm()) {
        cancelStorm();
        view.message = "Storm cancelled.";
        return;
      }
      if (targetingSmoke()) {
        cancelSmoke();
        view.message = "Smoke Screen cancelled.";
        return;
      }
      if (targetingIronCurtain()) {
        cancelIronCurtain();
        view.message = "Iron Curtain cancelled.";
        return;
      }
      if (targetingTrench() !== undefined) {
        cancelTrench();
        view.message =
          trenchMode() === "fill"
            ? "Trench filling cancelled."
            : "Trench digging cancelled.";
        return;
      }
      if (placingTunnel()) {
        cancelTunnelPlacement();
        view.message = "Tunnel construction cancelled.";
        return;
      }
      if (targetingDrone()) {
        cancelDrone();
        view.message = "Strike drone cancelled.";
        return;
      }
      if (planningRecon()) {
        cancelRecon();
        view.message = "Recon drone cancelled.";
        return;
      }
      if (abandonCategoryRally()) return;
      if (placingBuilding()) {
        cancelPlacement();
        view.message = "Construction cancelled.";
        sound("cancel");
        return;
      }
      if (targetingClearObstacle()) {
        cancelClearObstacle();
        view.message = "Clear obstacle cancelled.";
        return;
      }
      if (targetingLineDeploy() || draggingLineDeploy()) {
        cancelLineDeploy();
        this.pointerStart = null;
        view.message = "Line deployment cancelled.";
        return;
      }
      if (view.patrolMode) {
        view.patrolMode = false;
        view.message = "Patrol cancelled.";
        return;
      }
      // Like the other aiming modes, Attack move ends without touching the
      // selection; a second Escape then clears it (#559).
      if (view.attackMode) {
        view.attackMode = false;
        view.message = "Attack move cancelled.";
        return;
      }
      view.selected = [];
      // The selection is compared by content, which cannot tell "cleared and
      // restored" from "never cleared" (for example Escape, then recalling a
      // one-unit control group). Escape ends the gesture explicitly.
      this.lastUnitClick = null;
    });
    this.scene.input.keyboard!.on("keydown", (event: KeyboardEvent) =>
      this.controlGroupKey(event),
    );
    this.scene.input.keyboard!.on("keydown", (event: KeyboardEvent) =>
      this.actionShortcutKey(event),
    );
    this.scene.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      const canPan =
        view.inspectingResult ||
        (view.started && !view.paused && view.state.outcome === "playing");
      const altDrag = p.button === 0 && (p.event as MouseEvent).altKey;
      if (p.button === 1 || altDrag) {
        if (!canPan) return;
        this.middlePan = { x: p.x, y: p.y, buttons: altDrag ? 1 : 4 };
        this.scene.game.canvas.style.cursor = "grabbing";
        return;
      }
      if (!view.started || view.paused || view.state.outcome !== "playing")
        return;
      if (draggingLineDeploy() && p.button === 0) {
        cancelLineDeploy();
        this.pointerStart = null;
        view.message = "Line deployment cancelled.";
        return;
      }
      const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
      this.pointerStart = {
        x: p.x,
        y: p.y,
        world: { x: world.x, y: world.y },
        button: p.button,
      };
    });
    this.scene.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.middlePan) {
        if (!(p.buttons & this.middlePan.buttons)) {
          this.stopMiddlePan();
          return;
        }
        this.camera.panByScreenDelta(
          p.x - this.middlePan.x,
          p.y - this.middlePan.y,
        );
        this.middlePan = { ...this.middlePan, x: p.x, y: p.y };
        return;
      }
      if (lineDeployPhase() === "picking-end") {
        const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
        updateLineDeployHover(this.roundWorld(world));
      }
      const start = this.pointerStart;
      if (!start) return;
      if (start.button === 2) {
        const blockedByMode =
          tacticalMarkers.isPlacing ||
          Boolean(placingBuilding()) ||
          placingTunnel() ||
          targetingAirstrike() ||
          targetingStorm() ||
          targetingDrone() ||
          planningRecon() ||
          targetingCategoryRally() !== undefined ||
          targetingTrench() !== undefined ||
          targetingClearObstacle() ||
          targetingAmbush() ||
          targetingFreezeShot() ||
          view.patrolMode ||
          targetingLineDeploy();
        if (blockedByMode) return;
        const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
        if (draggingLineDeploy()) {
          updateLineDeployHover(this.roundWorld(world));
          return;
        }
        if (
          Math.hypot(p.x - start.x, p.y - start.y) >= LINE_DRAG_THRESHOLD_PX
        ) {
          beginRightDragLineDeploy(
            this.roundWorld(start.world),
            this.roundWorld(world),
            view.attackMode,
            p.event.shiftKey,
          );
        }
        return;
      }
      if (start.button !== 0 || Math.hypot(p.x - start.x, p.y - start.y) < 5)
        return;
      const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
      this.box = {
        x: Math.min(start.world.x, world.x),
        y: Math.min(start.world.y, world.y),
        width: Math.abs(world.x - start.world.x),
        height: Math.abs(world.y - start.world.y),
      };
    });
    this.scene.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      if (this.middlePan && (p.button === 1 || p.button === 0)) {
        this.stopMiddlePan();
        return;
      }
      this.pointerUp(p);
    });
    this.scene.input.on("wheel", (p: Phaser.Input.Pointer) => {
      if (p.event.target !== this.scene.game.canvas) return;
      const event = p.event as WheelEvent;
      // Browsers report a trackpad pinch as a wheel event with Ctrl set (#606).
      applyWheel(this.camera, event, event.ctrlKey ? p : undefined);
    });
  }
  /**
   * True only the first time Phaser delivers this event to a guarded handler.
   * The record is shared, so guard at most one handler per key.
   */
  private firstDelivery(event: KeyboardEvent): boolean {
    return this.keyGuard.firstDelivery(event);
  }
  /**
   * With the headquarters selected, R/T/C queue units and F/Q/Z start (or
   * cancel) building placement; with other selections C toggles a Bulldozer's
   * Clear obstacle; G selects combat units; V camouflages selected Sentinels.
   * The action is resolved from the selection before the press is consumed,
   * because C has two meanings and the guard accepts each press only once
   * (#453). Each calls the same function as its button, once per press.
   */
  private actionShortcutKey(event: KeyboardEvent): void {
    const action = battlefieldShortcut(event, {
      state: view.state,
      selected: view.selected,
      clearingObstacle: targetingClearObstacle(),
    });
    if (!action || !this.keyGuard.acceptsPress(event)) return;
    if (action.type === "produce")
      produceFromShortcut(action.kind, event.shiftKey);
    else if (action.type === "build") buildFromShortcut(action.kind);
    else if (action.type === "camouflage") useCamouflage();
    else if (action.type === "scatter") useScatter();
    else if (action.type === "clear-obstacle") {
      if (view.state.outcome === "playing") toggleClearObstacle();
    } else if (selectArmyShortcutAllowed(view)) {
      if (action.type === "select-idle-combat") selectIdleCombatUnits();
      else selectArmy();
    }
  }
  /** Shift+1–9 saves the selection as a group; 1–9 selects that group. */
  private controlGroupKey(event: KeyboardEvent): void {
    const slot = controlGroupSlot(event);
    // Any other key between two presses of a group starts the pair over (#438).
    if (slot === null) {
      if (
        keyResetsGroupPress(event) &&
        !event.repeat &&
        this.groupPressGuard.firstDelivery(event)
      )
        forgetGroupPress();
      return;
    }
    // Leave Ctrl/Cmd/Alt + number to the browser, which uses them for tabs.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTextEntryTarget(event.target)) return;
    event.preventDefault();
    if (event.repeat || !this.firstDelivery(event)) return;
    if (event.shiftKey) assignControlGroup(slot);
    else {
      const focus = recallControlGroup(slot, event.timeStamp);
      if (focus) jumpToGroup(this.camera, focus);
    }
  }
  reset(): void {
    cancelFreezeShot();
    cancelAmbushTargeting();
    cancelTunnelPlacement();
    cancelAirstrike();
    cancelTrench();
    cancelDrone();
    cancelRecon();
    cancelCategoryRally();
    cancelPlacement();
    cancelClearObstacle();
    cancelLineDeploy();
    resetProductionBatch();
    this.stopMiddlePan();
    this.pointerStart = null;
    this.box = null;
    this.marker = null;
    this.lastUnitClick = null;
  }
  private stopMiddlePan(): void {
    if (!this.middlePan) return;
    this.middlePan = null;
    if (this.scene.game?.canvas) this.scene.game.canvas.style.cursor = "";
  }
  /** Pan direction (-1..1 per axis) when the pointer rests near a battlefield edge. */
  edgePanVector(): Point {
    if (!settings().edgeScroll || this.middlePan || this.box)
      return { x: 0, y: 0 };
    const pointer = this.pointerClient;
    const canvas = this.scene.game.canvas;
    if (!pointer || document.elementFromPoint(pointer.x, pointer.y) !== canvas)
      return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    let x = 0;
    let y = 0;
    if (pointer.x - rect.left < EDGE_SCROLL_MARGIN) x = -1;
    else if (rect.right - pointer.x < EDGE_SCROLL_MARGIN) x = 1;
    if (pointer.y - rect.top < EDGE_SCROLL_MARGIN) y = -1;
    else if (rect.bottom - pointer.y < EDGE_SCROLL_MARGIN) y = 1;
    return { x, y };
  }
  /** The observed enemy directly under the pointer, never an unseen one. */
  hoveredEnemy(): ReturnType<typeof pickAt> {
    const pointer = this.pointerClient;
    const canvas = this.scene.game.canvas;
    if (!pointer || document.elementFromPoint(pointer.x, pointer.y) !== canvas)
      return undefined;
    const active = this.scene.input.activePointer;
    const world = this.scene.cameras.main.getWorldPoint(active.x, active.y);
    const target = this.pickObservedAt(this.roundWorld(world));
    return target?.owner === 1 && target.health > 0 ? target : undefined;
  }
  /** Share the same observed, pixel-accurate picking for hover and clicks. */
  private pickObservedAt(point: Point): ReturnType<typeof pickAt> {
    return pickAt(observed().entities, point, (entity) =>
      onSilhouette(entity.kind, this.spriteFor(entity.id), point),
    );
  }
  /** Recalculate after camera changes even when the mouse has not moved. */
  updatePlacement(): void {
    const placing = Boolean(placingBuilding());
    const clearing = targetingClearObstacle();
    const pickingLine = lineDeployPhase() === "picking-end";
    if (
      !placing &&
      !clearing &&
      !pickingLine &&
      !placingTunnel() &&
      targetingTrench() === undefined &&
      !targetingAmbush()
    )
      return;
    const pointer = this.pointerClient;
    const canvas = this.scene.game.canvas;
    if (
      !pointer ||
      document.elementFromPoint(pointer.x, pointer.y) !== canvas
    ) {
      updateAmbushHover(undefined);
      updateTunnelHover(undefined);
      if (placing) updatePlacementHover(undefined);
      if (clearing) updateClearHover(undefined);
      if (pickingLine) updateLineDeployHover(undefined);
      updateTrenchHover(undefined);
      return;
    }
    const camera = this.scene.cameras.main;
    const originX = camera.width * camera.originX;
    const originY = camera.height * camera.originY;
    const scrollX = camera.useBounds
      ? camera.clampX(camera.scrollX)
      : camera.scrollX;
    const scrollY = camera.useBounds
      ? camera.clampY(camera.scrollY)
      : camera.scrollY;
    // Scene updates run before Camera.preRender. Build the upcoming transform
    // with Phaser's Float32 matrix operations so it rounds like the native click.
    const matrix = this.placementMatrix
      .applyITRS(originX, originY, 0, camera.zoomX, camera.zoomY)
      .translate(-scrollX - originX, -scrollY - originY);
    matrix.e += camera.x;
    matrix.f += camera.y;
    const x = this.scene.scale.transformX(pointer.x + window.scrollX);
    const y = this.scene.scale.transformY(pointer.y + window.scrollY);
    const world = this.roundWorld(matrix.applyInverse(x, y));
    if (placing) updatePlacementHover(world);
    if (clearing) updateClearHover(world);
    if (pickingLine) updateLineDeployHover(world);
    updateAmbushHover(world);
    updateTrenchHover(world);
    updateTunnelHover(world);
  }
  private roundWorld(world: Point): Point {
    return { x: Math.round(world.x / scale), y: Math.round(world.y / scale) };
  }
  private pointerUp(p: Phaser.Input.Pointer): void {
    const start = this.pointerStart;
    const previousClick = this.lastUnitClick;
    this.lastUnitClick = null;
    this.pointerStart = null;
    if (
      !start ||
      !view.started ||
      view.paused ||
      view.state.outcome !== "playing"
    ) {
      this.box = null;
      return;
    }
    const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
    const destination = this.roundWorld(world);
    if (start.button === 2 && draggingLineDeploy()) {
      if (finishRightDragLineDeploy(destination, p.event.shiftKey))
        this.marker = { x: world.x, y: world.y, tick: view.state.tick };
      this.box = null;
      return;
    }
    if (tacticalMarkers.isPlacing) {
      if (start.button === 0 && !this.box) {
        const marker = tacticalMarkers.place(destination, view.state.map);
        if (marker) view.message = "Tactical marker placed.";
      } else if (start.button !== 0) {
        tacticalMarkers.cancelPlacement();
      }
      this.box = null;
      return;
    }
    if (
      handleTunnelPlacementClick(
        start.button,
        Boolean(this.box),
        destination,
      ) ||
      handlePlacementClick(start.button, Boolean(this.box), destination) ||
      handleTrenchClick(start.button, Boolean(this.box), destination) ||
      handleAirstrikeClick(start.button, Boolean(this.box), destination) ||
      handleSmokeClick(start.button, Boolean(this.box), destination) ||
      handleIronCurtainClick(start.button, Boolean(this.box), destination) ||
      handleDroneClick(start.button, Boolean(this.box), destination) ||
      handleCategoryRallyClick(start.button, Boolean(this.box), destination) ||
      handleReconClick(start.button, Boolean(this.box), destination) ||
      handleClearClick(start.button, Boolean(this.box), destination) ||
      handleLineDeployClick(
        start.button,
        Boolean(this.box),
        destination,
        p.event.shiftKey,
      ) ||
      handleAmbushClick(start.button, Boolean(this.box), destination) ||
      handlePatrolClick(start.button, Boolean(this.box), destination) ||
      handleStormClick(start.button, Boolean(this.box), destination)
    ) {
      this.box = null;
      return;
    }
    if (this.box && start.button === 0) {
      const box = this.box;
      const contains = (x: number, y: number) =>
        x >= box.x &&
        x <= box.x + box.width &&
        y >= box.y &&
        y <= box.y + box.height;
      const ids = view.state.entities
        .filter((e) => {
          if (e.owner !== 0 || e.tunnel || !isUnit(e) || e.kind === "scout")
            return false;
          // A flyer is selected by its drawn body, not its ground shadow.
          if (contains(e.x * scale, e.y * scale - altitudeOf(e.kind)))
            return true;
          const body = e.kind === "anti-tank-drone" && this.spriteFor(e.id);
          return !!body && contains(body.x, body.y);
        })
        .map((e) => e.id);
      if (!p.event.shiftKey) view.selected = ids;
      else if (ids.length) {
        // A Scout selected directly stays independent when building a squad.
        const retained = view.selected.filter(
          (id) =>
            view.state.entities.find((e) => e.id === id)?.kind !== "scout",
        );
        view.selected = [...new Set([...retained, ...ids])];
      }
      this.box = null;
      return;
    }
    this.box = null;
    // Enemies out of sight are not observed, so a click there cannot pick one.
    const target = this.pickObservedAt(destination);
    // Like other targeting modes, a right-click only cancels an armed shot.
    if (start.button !== 0 ? cancelFreezeShot() : fireFreezeShotAt(target))
      return;
    if (start.button === 0 && !view.attackMode && selectGarrisonAt(destination))
      return;
    if (start.button === 0) clearGarrisonSelection();
    if (start.button === 0 && !view.attackMode) {
      if (target?.owner === 0) {
        const now = performance.now();
        const isDoubleClick =
          isUnit(target) &&
          !p.event.shiftKey &&
          completesDoubleClick(previousClick, target.id, now, view.selected);
        if (isDoubleClick) {
          const camView = this.scene.cameras.main.worldView;
          const visibleIds = view.state.entities
            .filter(
              (e) =>
                e.owner === 0 &&
                !e.tunnel &&
                e.kind === target.kind &&
                e.x * scale >= camView.x &&
                e.x * scale <= camView.right &&
                e.y * scale >= camView.y &&
                e.y * scale <= camView.bottom,
            )
            .map((e) => e.id);
          view.selected = p.event.shiftKey
            ? [...new Set([...view.selected, ...visibleIds])]
            : visibleIds.length
              ? visibleIds
              : [target.id];
        } else {
          view.selected = p.event.shiftKey
            ? isUnit(target)
              ? toggleSelectedUnit(view.selected, target.id)
              : [...new Set([...view.selected, target.id])]
            : [target.id];
          this.lastUnitClick =
            isUnit(target) && !p.event.shiftKey
              ? rememberUnitClick(target.id, now, view.selected)
              : null;
        }
        sound("order");
      } else {
        view.selected = [];
      }
      return;
    }
    const units = selectedUnits().filter(
        (e) => !view.attackMode || DEFINITIONS[e.kind].behavior !== "intercept",
      ),
      soldiers = units.filter((e) => canAttack(e.kind)),
      escorts = soldiers.filter(
        (e) => DEFINITIONS[e.kind].behavior === "combat",
      ),
      harvesters = units.filter(
        (e) => DEFINITIONS[e.kind].behavior === "harvest",
      ),
      bulldozers = units.filter(
        (e) => DEFINITIONS[e.kind].behavior === "clear",
      );
    if (!units.length) {
      if (issueGroundOrder(destination, p.event.shiftKey))
        this.marker = { x: world.x, y: world.y, tick: view.state.tick };
      return;
    }
    // Right click on an enemy building sends the selected Engineers to
    // capture it (#142); armed units still attack it below.
    const special = start.button === 2 && !view.attackMode && !p.event.shiftKey;
    const engineers = special ? engineersToCapture(units, target, 0) : [];
    // ...and on a completed enemy Refinery, the selected Thieves to steal
    // from it (#830).
    const thieves = special ? thievesToInfiltrate(units, target, 0) : [];
    if (engineers.length && target)
      issue({
        type: "capture",
        entityIds: engineers.map((e) => e.id),
        buildingId: target.id,
      });
    if (thieves.length && target)
      issue({
        type: "infiltrate",
        entityIds: thieves.map((e) => e.id),
        refineryId: target.id,
      });
    if ((engineers.length || thieves.length) && !soldiers.length) return;
    const plan = planEnemyClick(soldiers, target, 0);
    if (
      start.button === 2 &&
      !view.attackMode &&
      target?.kind === "tunnel-entrance"
    ) {
      issue({
        type: "enter-tunnel",
        entityIds: units.map((e) => e.id),
        entranceId: target.id,
      });
      return;
    }
    // Right click on your own Troop Transport sends the selected Sentinels
    // aboard (#392).
    if (
      start.button === 2 &&
      !view.attackMode &&
      target?.owner === 0 &&
      transportAvailableInMode(target.kind, view.state.mode) &&
      units.some((e) => e.kind === "soldier")
    ) {
      issue({
        type: "board",
        entityIds: units.filter((e) => e.kind === "soldier").map((e) => e.id),
        transportId: target.id,
      });
      return;
    }
    // Right click on your own Repair Depot sends the selected damaged
    // vehicles in to be repaired, one at a time (#747). With no ground
    // vehicle selected it gives no order, so infantry do not walk up to it
    // as if they could enter.
    const vehicles = units.filter(canEnterRepairDepot);
    if (
      start.button === 2 &&
      !view.attackMode &&
      !p.event.shiftKey &&
      target?.owner === 0 &&
      target.kind === "repair-depot"
    ) {
      if (!vehicles.length) {
        view.message = "Only ground vehicles can enter the Repair Depot.";
        return;
      }
      const damaged = vehicles.filter((e) => e.health < e.maxHealth);
      if (damaged.length)
        issue({
          type: "enter-repair-depot",
          entityIds: damaged.map((e) => e.id),
          depotId: target.id,
        });
      else view.message = "The selected vehicles are already at full health.";
      return;
    }
    if (
      start.button === 2 &&
      !view.attackMode &&
      !p.event.shiftKey &&
      target?.owner === 0 &&
      isHarvester(target.kind) &&
      escorts.length
    ) {
      issue({
        type: "escort",
        entityIds: escorts.map((e) => e.id),
        targetId: target.id,
      });
    } else if (!p.event.shiftKey && target && plan.type === "attack") {
      issue({
        type: "attack",
        entityIds: plan.attackers.map((e) => e.id),
        targetId: target.id,
      });
      // Units whose weapon reaches the target's layer but whose target rule
      // refuses it (an RPG soldier and enemy infantry) walk with the rest: an
      // attack-move to the target lets them engage only what they may fire at.
      if (plan.followers.length)
        issue({
          type: "attack-move",
          entityIds: plan.followers.map((e) => e.id),
          destination: { x: target.x, y: target.y },
        });
    } else if (!p.event.shiftKey && plan.type === "refuse") {
      // Nothing selected can hit that enemy, so issue no order at all. A
      // Shift-click is a queued waypoint, not an attack, so it is not refused.
      view.message =
        plan.reason ??
        (soldiers.every((e) => DEFINITIONS[e.kind].behavior === "intercept")
          ? "Choose an enemy Tank or infantry unit for the drone."
          : "Selected units cannot hit that target.");
      // Leave attack move like any other click on the battlefield, so the
      // status line shows the reason instead of the attack-move prompt.
      view.attackMode = false;
      return;
    } else if (
      start.button !== 2 ||
      view.attackMode ||
      p.event.shiftKey ||
      !handleCableCarClick(destination, units)
    ) {
      // The nearest deposit under the click, so a salvage pile lying beside
      // a crystal field can be chosen.
      const deposit = observed()
        .map.deposits.filter(
          (d) => distance(d, destination) < 1600 && d.amount > 0,
        )
        .sort(
          (a, b) =>
            distance(a, destination) - distance(b, destination) || a.id - b.id,
        )[0];
      const tileX = Math.floor(destination.x / TILE);
      const tileY = Math.floor(destination.y / TILE);
      if (
        bulldozers.length &&
        !view.attackMode &&
        !p.event.shiftKey &&
        isClearableTile(view.state, tileX, tileY, 0)
      ) {
        issue({
          type: "clear-obstacle",
          entityIds: bulldozers.map((e) => e.id),
          tileX,
          tileY,
        });
        const others = units.filter(
          (e) => DEFINITIONS[e.kind].behavior !== "clear",
        );
        if (others.length)
          issue({
            type: "move",
            entityIds: others.map((e) => e.id),
            destination,
          });
      } else if (
        deposit &&
        harvesters.length &&
        !view.attackMode &&
        !p.event.shiftKey
      ) {
        issue({
          type: "harvest",
          entityIds: harvesters.map((e) => e.id),
          depositId: deposit.id,
        });
        if (soldiers.length)
          issue({
            type: "move",
            entityIds: soldiers.map((e) => e.id),
            destination,
          });
      } else
        issueGroundOrder(
          target && isBuilding(target)
            ? { x: target.x, y: target.y }
            : destination,
          p.event.shiftKey,
        );
    }
    this.marker = { x: world.x, y: world.y, tick: view.state.tick };
    view.attackMode = false;
  }
}
import { selectGarrisonAt, clearGarrisonSelection } from "./garrison";
