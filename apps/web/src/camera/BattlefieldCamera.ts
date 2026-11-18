import type Phaser from "phaser";
import type { Point } from "@bac/shared";
import { headquarters } from "@bac/simulation";
import { view } from "../game/session";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "../rendering/metrics";
import { PAN_SPEED_FACTORS, settings } from "../settings";
import { restoredZoom, ViewBookmark, type CameraView } from "./view-bookmark";

/** Zoom at which one tile is drawn at its natural size. */
const DEFAULT_ZOOM = 1;
/** Fewest tiles that must fit across the viewport at the starting zoom. */
const MIN_VISIBLE_TILES = 14;
const MAX_ZOOM = 1.6;
/** The closest zoom-out limit; small screens may go further to fit the whole map. */
const MIN_ZOOM = 0.42;

export class BattlefieldCamera {
  private lastCenter: Point | null = null;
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

  /** Zoom that shows the entire battlefield with a small margin. */
  private fitZoom(): number {
    const map = this.mapPixels;
    return Math.min(
      this.camera.width / (map.width + 100),
      this.camera.height / (map.height + 60),
    );
  }

  private minZoom(): number {
    return Math.min(MIN_ZOOM, this.fitZoom());
  }

  /** Bounds that let the map be centered at the current zoom without exposing empty space. */
  private updateBounds(): void {
    const map = this.mapPixels,
      zoom = this.camera.zoom;
    const padX = Math.max(80, (this.camera.width / zoom - map.width) / 2);
    const padY = Math.max(80, (this.camera.height / zoom - map.height) / 2);
    this.camera.setBounds(
      -padX,
      -padY,
      map.width + padX * 2,
      map.height + padY * 2,
    );
  }

  private setZoomKeepingCenter(zoom: number): void {
    const center = this.center();
    this.camera.setZoom(Math.max(this.minZoom(), Math.min(MAX_ZOOM, zoom)));
    this.updateBounds();
    this.centerOnScreenPoint(center);
  }

  /** Starting view: close to the player's headquarters at a readable unit size. */
  reset(): void {
    this.bookmark.clear();
    const startZoom = Math.min(
      DEFAULT_ZOOM,
      this.camera.width / (MIN_VISIBLE_TILES * TILE_PIXELS),
    );
    this.camera.setZoom(Math.max(this.minZoom(), startZoom));
    this.updateBounds();
    this.focusHeadquarters();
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
    const center = this.lastCenter ?? this.center();
    this.camera.setZoom(
      Math.max(this.minZoom(), Math.min(MAX_ZOOM, this.camera.zoom)),
    );
    this.updateBounds();
    this.centerOnScreenPoint(center);
  }

  zoomBy(factor: number): void {
    this.setZoomKeepingCenter(this.camera.zoom * factor);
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
    this.camera.centerOn(point.x, point.y);
  }

  /** Centers on a simulation-space position. */
  centerOnWorld(point: Point): void {
    this.centerOnScreenPoint({ x: point.x * scale, y: point.y * scale });
  }

  focusHeadquarters(): void {
    const hq = headquarters(view.state, 0);
    if (hq) this.centerOnWorld(hq);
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

  pan(keys: Record<string, Phaser.Input.Keyboard.Key>, delta: number): void {
    const speed =
        (delta * PAN_SPEED_FACTORS[settings().panSpeed]) / this.camera.zoom,
      camera = this.camera;
    if (keys.A!.isDown || keys.LEFT!.isDown) camera.scrollX -= speed;
    if (keys.D!.isDown || keys.RIGHT!.isDown) camera.scrollX += speed;
    if (keys.W!.isDown || keys.UP!.isDown) camera.scrollY -= speed;
    if (keys.S!.isDown || keys.DOWN!.isDown) camera.scrollY += speed;
  }
}
