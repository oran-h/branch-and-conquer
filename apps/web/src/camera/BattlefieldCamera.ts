import type Phaser from "phaser";
import { TILE, type Point } from "@bac/shared";
import { headquarters, isUnit } from "@bac/simulation";
import { view } from "../game/session";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "../rendering/metrics";
import { PAN_SPEED_FACTORS, settings } from "../settings";
import { coveredBottomOfBattlefield } from "./covered-bottom";
import { zoomAnchorCenter } from "./zoom-anchor";
import { restoredZoom, ViewBookmark, type CameraView } from "./view-bookmark";

/** Zoom at which one tile is drawn at its natural size. */
const DEFAULT_ZOOM = 1;
/** Fewest tiles that must fit across the viewport at the starting zoom. */
const MIN_VISIBLE_TILES = 14;
const MAX_ZOOM = 1.6;
/** The closest zoom-out limit; small screens may go further to fit the whole map. */
const MIN_ZOOM = 0.42;
/**
 * Phone mode zoom-out limit. Below it a unit is too small to tap with a
 * finger. It is raised further when needed so the view never shows past the
 * map edge. The zoom-in limit stays `MAX_ZOOM`, the closest the art is drawn.
 */
const PHONE_MIN_ZOOM = 0.5;
type PanKey = "A" | "D" | "W" | "S" | "LEFT" | "RIGHT" | "UP" | "DOWN";
const ARROW_KEYS: readonly string[] = ["LEFT", "RIGHT", "UP", "DOWN"];

export class BattlefieldCamera {
  private lastCenter: Point | null = null;
  private fittingMap = false;
  private followedUnitId: number | null = null;
  /**
   * Whether the player has moved the view since the starting view was set.
   * In Phone mode the starting view is set again whenever the layout changes
   * (the Phone mode toggle, a rotation) until they do.
   */
  private viewMoved = false;

  private eligibleUnit() {
    if (!Array.isArray(view.selected) || view.selected.length !== 1)
      return null;
    return (
      view.state.entities.find(
        (entity) =>
          entity.id === view.selected[0] &&
          entity.owner === 0 &&
          entity.health > 0 &&
          !entity.tunnel &&
          isUnit(entity),
      ) ?? null
    );
  }

  followState(): { following: boolean; canFollow: boolean } {
    const unit = this.eligibleUnit();
    const canFollow =
      view.started && view.state.outcome === "playing" && !!unit;
    if (
      this.followedUnitId !== null &&
      (!canFollow || unit?.id !== this.followedUnitId)
    ) {
      this.followedUnitId = null;
    }
    return { following: this.followedUnitId !== null, canFollow };
  }

  toggleFollow(): void {
    this.viewMoved = true;
    if (this.followState().following) {
      this.followedUnitId = null;
      return;
    }
    if (!this.followState().canFollow) return;
    this.followedUnitId = this.eligibleUnit()!.id;
    this.updateFollow();
  }

  updateFollow(): void {
    if (!this.followState().following) return;
    const unit = this.eligibleUnit();
    if (!unit) return;
    this.fittingMap = false;
    this.centerWithoutCancelling({
      x: unit.x * scale,
      y: unit.y * scale,
    });
  }

  private centerWithoutCancelling(point: Point): void {
    this.fittingMap = false;
    this.camera.centerOn(point.x, point.y);
  }
  private readonly bookmark = new ViewBookmark();
  constructor(private readonly scene: Phaser.Scene) {}

  private get camera(): Phaser.Cameras.Scene2D.Camera {
    return this.scene.cameras.main;
  }

  private get mapPixels(): { width: number; height: number } {
    return {
      width: view.state.map.width * TILE_PIXELS,
      height: view.state.map.height * TILE_PIXELS,
    };
  }

  /** Zoom that shows the entire battlefield cleanly (tiny 1px/side safety epsilon for exact fit). */
  private fitZoom(): number {
    const map = this.mapPixels;
    return Math.min(
      this.camera.width / (map.width + 2),
      this.camera.height / (map.height + 2),
    );
  }

  /** Smallest zoom at which the view still covers the map in both directions. */
  private coverZoom(): number {
    const map = this.mapPixels;
    return Math.max(
      this.camera.width / map.width,
      this.camera.height / map.height,
    );
  }

  private minZoom(): number {
    if (settings().phoneMode)
      return Math.min(MAX_ZOOM, Math.max(PHONE_MIN_ZOOM, this.coverZoom()));
    return Math.min(MIN_ZOOM, this.fitZoom());
  }

  /** Bounds that clamp strictly to map edges during Pan/Zoom and center cleanly in Fit Map. */
  private updateBounds(): void {
    const map = this.mapPixels,
      zoom = this.camera.zoom;
    const padX = Math.max(0, (this.camera.width / zoom - map.width) / 2);
    const padY = Math.max(0, (this.camera.height / zoom - map.height) / 2);
    this.camera.setBounds(
      -padX,
      -padY,
      map.width + padX * 2,
      map.height + padY * 2,
    );
  }

  /** Starting view: close to the player's headquarters at a readable unit size. */
  reset(): void {
    this.followedUnitId = null;
    this.bookmark.clear();
    this.camera.setZoom(this.readableZoom());
    this.updateBounds();
    this.focusHeadquarters();
    // Phone mode: the headquarters in the middle of the part of the battlefield
    // that is not under the command sheet.
    if (settings().phoneMode) {
      const covered = coveredBottomOfBattlefield();
      if (covered > 0) {
        const center = this.center();
        this.centerWithoutCancelling({
          x: center.x,
          y: center.y + covered / 2 / this.camera.zoom,
        });
      }
    }
    this.viewMoved = false;
  }

  /** The starting view's zoom: tiles at their natural size, or enough of them across a narrow viewport. */
  private readableZoom(): number {
    const zoom = Math.min(
      DEFAULT_ZOOM,
      this.camera.width / (MIN_VISIBLE_TILES * TILE_PIXELS),
    );
    return Math.max(this.minZoom(), zoom);
  }

  /**
   * Centres on a battlefield point (screen pixels at zoom 1) and zooms in to
   * at least the starting view's readable zoom (#602). It never zooms out, so
   * a closer view the player chose is kept.
   */
  closeUpOnScreenPoint(point: Point): void {
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(this.camera.zoom, this.readableZoom()),
    );
    this.camera.setZoom(zoom);
    this.updateBounds();
    this.centerOnScreenPoint(point);
  }

  /**
   * Records the view center each frame. Phaser resizes the camera by keeping
   * its scroll offset, which shifts the center, so resize() restores this one.
   */
  remember(): void {
    this.lastCenter = this.center();
  }

  /** Keeps the current view when the viewport changes size. */
  resize(): void {
    if (this.fittingMap) {
      this.fitMap();
      return;
    }
    // Phone mode, view not moved yet: frame the headquarters again for the new
    // layout instead of keeping the old centre, which the layout change (the
    // toggle, a rotation) may have left on fog.
    if (settings().phoneMode && !this.viewMoved) {
      this.reset();
      return;
    }
    const center = this.lastCenter ?? this.center();
    this.camera.setZoom(
      Math.max(this.minZoom(), Math.min(MAX_ZOOM, this.camera.zoom)),
    );
    this.updateBounds();
    this.centerWithoutCancelling(center);
    this.updateFollow();
  }

  zoomBy(factor: number, pointer?: Point): void {
    this.viewMoved = true;
    const camera = this.camera;
    const zoom = Math.max(
      this.minZoom(),
      Math.min(MAX_ZOOM, camera.zoom * factor),
    );
    if (zoom === camera.zoom) return;
    // Use current scroll/zoom rather than Phaser's last-rendered transform:
    // several wheel events may arrive before the next render.
    const offset = pointer
      ? {
          x: pointer.x - camera.x - camera.width * camera.originX,
          y: pointer.y - camera.y - camera.height * camera.originY,
        }
      : { x: 0, y: 0 };
    const center = zoomAnchorCenter(this.center(), offset, camera.zoom, zoom);
    camera.setZoom(zoom);
    this.updateBounds();
    this.centerWithoutCancelling(center);
    // Phone mode keeps the view on the map right away, rather than at the
    // next render, so a pinch that arrives before it cannot start from a view
    // past the edge.
    if (settings().phoneMode) this.clampScroll();
    this.updateFollow();
  }

  private clampScroll(): void {
    const camera = this.camera;
    camera.scrollX = camera.clampX(camera.scrollX);
    camera.scrollY = camera.clampY(camera.scrollY);
  }

  /** Re-applies the zoom limits and keeps the view, e.g. after Phone mode changes. */
  applyZoomLimits(): void {
    this.resize();
    if (settings().phoneMode) this.clampScroll();
  }

  /** Whole-map overview, maintained on resize until the next manual navigation. */
  fitMap(): void {
    this.viewMoved = true;
    this.followedUnitId = null;
    const map = this.mapPixels;
    // Fit Map shows the whole map even below the Phone mode pinch limit.
    this.camera.setZoom(Math.min(MAX_ZOOM, this.fitZoom()));
    this.updateBounds();
    this.centerOnScreenPoint({ x: map.width / 2, y: map.height / 2 });
    this.fittingMap = true;
  }

  /** Read-only presentation state for the camera buttons and percentage. */
  zoomState(): { percent: number; canZoomIn: boolean; canZoomOut: boolean } {
    const zoom = this.camera.zoom;
    return {
      percent: Math.round(zoom * 100),
      canZoomIn: zoom < MAX_ZOOM - 1e-8,
      canZoomOut: zoom > this.minZoom() + 1e-8,
    };
  }

  /** The battlefield point (in screen pixels at zoom 1) at the center of the view. */
  center(): Point {
    // Phaser zooms around the camera origin, so this holds at any zoom and
    // does not depend on worldView, which only refreshes during rendering.
    const camera = this.camera;
    return {
      x: camera.scrollX + camera.width * camera.originX,
      y: camera.scrollY + camera.height * camera.originY,
    };
  }

  /** The visible battlefield area in screen pixels at zoom 1. */
  visibleArea(): { x: number; y: number; width: number; height: number } {
    const center = this.center(),
      width = this.camera.width / this.camera.zoom,
      height = this.camera.height / this.camera.zoom;
    return {
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
    };
  }

  centerOnScreenPoint(point: Point): void {
    this.viewMoved = true;
    this.followedUnitId = null;
    this.centerWithoutCancelling(point);
  }

  /** Centers on a simulation-space position. */
  centerOnWorld(point: Point): void {
    this.centerOnScreenPoint({ x: point.x * scale, y: point.y * scale });
  }

  focusHeadquarters(): void {
    const hq = headquarters(view.state, 0);
    if (hq) this.centerOnWorld(hq);
    // A combat laboratory has no headquarters: its squads face each other
    // across the middle of the arena (#629).
    else if (view.state.mode === "laboratory")
      this.centerOnWorld({
        x: (view.state.map.width * TILE) / 2,
        y: (view.state.map.height * TILE) / 2,
      });
  }

  /**
   * Centres on headquarters and remembers the view it left, so the player can
   * return to it (#130). Returns whether a view was remembered.
   */
  jumpToHeadquarters(): boolean {
    const before = this.currentView();
    this.focusHeadquarters();
    return this.bookmark.recordJump(before, this.currentView());
  }

  /**
   * Centres on a simulation-space position and remembers the view it left,
   * like the headquarters jump. Returns whether a view was remembered.
   */
  jumpToPoint(point: Point): boolean {
    const before = this.currentView();
    this.centerOnWorld(point);
    return this.bookmark.recordJump(before, this.currentView());
  }

  /**
   * Centres on an alert's position (U, #641). Consecutive alert jumps keep the
   * view saved before the first one; see `ViewBookmark.recordAlertJump`.
   * Returns whether a view to return to was saved or kept.
   */
  jumpToAlert(point: Point): boolean {
    const before = this.currentView();
    this.centerOnWorld(point);
    return this.bookmark.recordAlertJump(before, this.currentView());
  }

  /**
   * Returns to the view remembered by the last jump to headquarters, at its
   * zoom kept within the current limits, and forgets it. Returns false when
   * there is no view to return to.
   */
  returnToSavedView(): boolean {
    const saved = this.bookmark.take();
    if (!saved) return false;
    this.camera.setZoom(restoredZoom(saved.zoom, this.minZoom(), MAX_ZOOM));
    this.updateBounds();
    this.centerOnScreenPoint(saved.center);
    return true;
  }

  private currentView(): CameraView {
    return { center: this.center(), zoom: this.camera.zoom };
  }

  /**
   * Pans by a screen-space pointer drag delta (middle-mouse drag), scaled by
   * the current zoom so the battlefield tracks directly beneath the cursor.
   */
  panByScreenDelta(dx: number, dy: number): void {
    if (!dx && !dy) return;
    this.viewMoved = true;
    this.fittingMap = false;
    this.followedUnitId = null;
    const camera = this.camera;
    camera.scrollX = camera.clampX(camera.scrollX - dx / camera.zoom);
    camera.scrollY = camera.clampY(camera.scrollY - dy / camera.zoom);
  }

  /**
   * Pans with the held keys and optional viewport edge-scroll direction.
   * Without `arrows` (a focused form field owns the arrow keys), only WASD
   * and edge scrolling pan.
   */
  pan(
    keys: Record<string, Phaser.Input.Keyboard.Key>,
    delta: number,
    arrows = true,
    edge?: Point,
  ): void {
    const speed =
        (delta * PAN_SPEED_FACTORS[settings().panSpeed]) / this.camera.zoom,
      camera = this.camera;
    const down = (key: PanKey) =>
      keys[key]!.isDown && (arrows || !ARROW_KEYS.includes(key));
    const keyX =
      (down("D") || down("RIGHT") ? 1 : 0) -
      (down("A") || down("LEFT") ? 1 : 0);
    const keyY =
      (down("S") || down("DOWN") ? 1 : 0) - (down("W") || down("UP") ? 1 : 0);
    const moveX = keyX !== 0 ? keyX : (edge?.x ?? 0);
    const moveY = keyY !== 0 ? keyY : (edge?.y ?? 0);
    if (!moveX && !moveY) return;
    this.viewMoved = true;
    if (this.fittingMap) this.fittingMap = false;
    this.followedUnitId = null;
    camera.scrollX = camera.clampX(camera.scrollX + moveX * speed);
    camera.scrollY = camera.clampY(camera.scrollY + moveY * speed);
  }
}
