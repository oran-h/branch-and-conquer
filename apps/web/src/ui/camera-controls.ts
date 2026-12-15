import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import { view } from "../game/session";
import { panModeActive, togglePanMode } from "../input/pan-mode";
import { $ } from "./dom";

type Camera = Pick<
  BattlefieldCamera,
  "zoomBy" | "fitMap" | "zoomState" | "followState" | "toggleFollow"
>;

const ICON_ZOOM_IN = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5L14 14M7 5v4M5 7h4"/></svg>`;
const ICON_ZOOM_OUT = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5L14 14M5 7h4"/></svg>`;
const ICON_FIT_MAP = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/></svg>`;
const ICON_FOLLOW = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2"/></svg>`;
const ICON_PAN = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pan-palm" d="M5 8.5V3.8a1 1 0 0 1 2 0V7.5M7 7V2.8a1 1 0 0 1 2 0V7M9 7V3.6a1 1 0 0 1 2 0V8M11 8V5.6a1 1 0 0 1 2 0v4.2a4.7 4.7 0 0 1-4.7 4.7h-.6a4.2 4.2 0 0 1-3.4-1.8L2.6 9.9a1 1 0 0 1 1.5-1.3L5 9.6"/></svg>`;

export function cameraControlsMarkup(): string {
  return `<div id="camera-controls" class="camera-controls" role="group" aria-label="Camera controls" hidden>
    <button id="zoom-out" type="button" aria-label="Zoom out" title="Zoom out around the center of the view" aria-disabled="true">${ICON_ZOOM_OUT}</button>
    <output id="zoom-level" aria-label="Zoom level" aria-live="polite" aria-atomic="true">100%</output>
    <button id="zoom-in" type="button" aria-label="Zoom in" title="Zoom in around the center of the view" aria-disabled="true">${ICON_ZOOM_IN}</button>
    <button id="fit-map" class="fit-map" type="button" aria-label="Fit map" title="Show the entire battlefield">${ICON_FIT_MAP}</button>
    <button id="follow-unit" class="follow-unit" type="button" aria-label="Follow unit" aria-pressed="false" aria-disabled="true" title="Keep one selected unit in view">${ICON_FOLLOW}</button>
    <button id="pan-mode" class="pan-mode" type="button" aria-label="Pan mode" aria-pressed="false" title="Pan mode: drag the battlefield with the left button (Esc to exit)">${ICON_PAN}</button>
  </div>`;
}

/** Native controls: buttons keep keyboard focus even when a zoom limit is reached. */
export class CameraControls {
  private readonly element = $("camera-controls");
  private readonly zoomIn = $("zoom-in");
  private readonly zoomOut = $("zoom-out");
  private readonly level = $("zoom-level");
  private readonly follow = $<HTMLButtonElement>("follow-unit");
  private readonly pan = $<HTMLButtonElement>("pan-mode");

  constructor(private readonly camera: () => Camera | undefined) {
    for (const [button, factor] of [
      [this.zoomIn, 1.1],
      [this.zoomOut, 0.9],
    ] as const) {
      button.addEventListener("click", () => {
        const camera = this.activeCamera();
        if (!camera) return;
        const state = camera.zoomState();
        if (factor > 1 ? state.canZoomIn : state.canZoomOut)
          camera.zoomBy(factor);
        this.update();
      });
    }
    $("fit-map").addEventListener("click", () => {
      this.activeCamera()?.fitMap();
      this.update();
    });
    this.follow.addEventListener("click", () => {
      const camera = this.activeCamera();
      if (!camera || !camera.followState().canFollow) return;
      camera.toggleFollow();
      this.update();
    });
    this.pan.addEventListener("click", () => {
      if (!this.activeCamera()) return;
      view.message = togglePanMode()
        ? "Pan mode: drag the battlefield with the left button. Esc exits."
        : "Pan mode off.";
      this.update();
    });
    this.update();
  }

  private activeCamera(): Camera | undefined {
    return view.started &&
      (view.state.outcome === "playing" || view.inspectingResult)
      ? this.camera()
      : undefined;
  }

  update(): void {
    const camera = this.activeCamera();
    if (this.element.hidden !== !camera) this.element.hidden = !camera;
    if (!camera) return;
    const { following, canFollow } = camera.followState();
    this.follow.setAttribute("aria-pressed", String(following));
    this.follow.setAttribute("aria-disabled", String(!canFollow));
    const panning = String(panModeActive());
    if (this.pan.getAttribute("aria-pressed") !== panning)
      this.pan.setAttribute("aria-pressed", panning);
    const { percent, canZoomIn, canZoomOut } = camera.zoomState();
    const label = `${percent}%`;
    if (this.level.textContent !== label) this.level.textContent = label;
    // Leave accessibility attributes alone when the camera has not changed.
    const inDisabled = String(!canZoomIn);
    const outDisabled = String(!canZoomOut);
    if (this.zoomIn.getAttribute("aria-disabled") !== inDisabled)
      this.zoomIn.setAttribute("aria-disabled", inDisabled);
    if (this.zoomOut.getAttribute("aria-disabled") !== outDisabled)
      this.zoomOut.setAttribute("aria-disabled", outDisabled);
  }
}
