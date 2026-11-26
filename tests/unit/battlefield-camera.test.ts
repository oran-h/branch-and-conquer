import type Phaser from "phaser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGame } from "../../packages/simulation/src/index";
import { BattlefieldCamera } from "../../apps/web/src/camera/BattlefieldCamera";
import { view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/game/session", () => ({ view: { state: null } }));

/** The camera API and bounds rules used by the real controller, without WebGL. */
function setup(width = 1078, height = 658) {
  let bounds = { x: 0, y: 0, width: 1600, height: 1120 };
  const raw = {
    width,
    height,
    x: 0,
    y: 0,
    originX: 0.5,
    originY: 0.5,
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
    setZoom(zoom: number) {
      this.zoom = zoom;
    },
    setBounds(x: number, y: number, width: number, height: number) {
      bounds = { x, y, width, height };
    },
    clampX(scroll: number) {
      const visible = this.width / this.zoom;
      const min = bounds.x + (visible - this.width) / 2;
      return Math.max(
        min,
        Math.min(Math.max(min, min + bounds.width - visible), scroll),
      );
    },
    clampY(scroll: number) {
      const visible = this.height / this.zoom;
      const min = bounds.y + (visible - this.height) / 2;
      return Math.max(
        min,
        Math.min(Math.max(min, min + bounds.height - visible), scroll),
      );
    },
    centerOn(x: number, y: number) {
      this.scrollX = this.clampX(x - this.width / 2);
      this.scrollY = this.clampY(y - this.height / 2);
    },
  };
  const controller = new BattlefieldCamera({
    cameras: { main: raw },
  } as unknown as Phaser.Scene);
  return { raw, controller };
}

beforeEach(() => {
  view.state = createGame();
});

function expectWholeMap(camera: BattlefieldCamera) {
  const area = camera.visibleArea();
  expect(area.x).toBeLessThan(0);
  expect(area.y).toBeLessThan(0);
  expect(area.x + area.width).toBeGreaterThan(view.state.map.width * 40);
  expect(area.y + area.height).toBeGreaterThan(view.state.map.height * 40);
  expect(camera.center()).toEqual({
    x: view.state.map.width * 20,
    y: view.state.map.height * 20,
  });
}

describe("whole-map camera overview", () => {
  it.each([
    [40, 28, 1078, 658],
    [40, 28, 1600, 970],
    [72, 48, 1078, 658],
    [72, 48, 1600, 970],
    [6, 4, 1078, 658],
  ])(
    "fits a %sx%s map in a %sx%s viewport",
    (mapWidth, mapHeight, width, height) => {
      view.state.map.width = mapWidth;
      view.state.map.height = mapHeight;
      const { controller } = setup(width, height);
      controller.fitMap();
      expectWholeMap(controller);
      const state = controller.zoomState();
      expect(state.percent).toBeGreaterThan(0);
      expect(state.percent).toBeLessThanOrEqual(160);
    },
  );

  it("maintains the complete overview when resized smaller and larger", () => {
    const { raw, controller } = setup(1600, 970);
    controller.fitMap();
    controller.remember();
    raw.width = 900;
    raw.height = 560;
    controller.resize();
    expectWholeMap(controller);
    const smallZoom = raw.zoom;
    raw.width = 1600;
    raw.height = 970;
    controller.resize();
    expectWholeMap(controller);
    expect(raw.zoom).toBeGreaterThan(smallZoom);
  });

  it.each([
    [72, 48, 0.9],
    [6, 4, 1.1],
  ])(
    "keeps fit mode when zoom is already clamped on a %sx%s map",
    (width, height, factor) => {
      view.state.map.width = width;
      view.state.map.height = height;
      const { raw, controller } = setup();
      controller.fitMap();
      const zoom = raw.zoom;
      controller.zoomBy(factor);
      expect(raw.zoom).toBe(zoom);
      raw.width = 200;
      raw.height = 150;
      controller.resize();
      expectWholeMap(controller);
    },
  );

  it.each(["zoom", "minimap", "home", "pan"])(
    "leaves auto-fit after manual %s navigation",
    (action) => {
      const { raw, controller } = setup();
      controller.fitMap();
      if (action === "zoom") controller.zoomBy(1.1);
      if (action === "minimap")
        controller.centerOnScreenPoint({ x: 700, y: 600 });
      if (action === "home") controller.focusHeadquarters();
      if (action === "pan") {
        const keys = Object.fromEntries(
          ["A", "D", "W", "S", "LEFT", "RIGHT", "UP", "DOWN"].map((key) => [
            key,
            { isDown: key === "D" },
          ]),
        );
        controller.pan(
          keys as unknown as Record<string, Phaser.Input.Keyboard.Key>,
          16,
        );
      }
      const zoom = raw.zoom;
      controller.remember();
      raw.width = 900;
      raw.height = 560;
      controller.resize();
      expect(raw.zoom).toBe(zoom);
    },
  );

  it("ignores the arrow keys, but not WASD, while a form field has focus (#281)", () => {
    const held = (key: string) =>
      Object.fromEntries(
        ["A", "D", "W", "S", "LEFT", "RIGHT", "UP", "DOWN"].map((k) => [
          k,
          { isDown: k === key },
        ]),
      ) as unknown as Record<string, Phaser.Input.Keyboard.Key>;
    const { raw, controller } = setup();
    controller.focusHeadquarters();
    const start = raw.scrollX;
    controller.pan(held("RIGHT"), 16, false);
    expect(raw.scrollX).toBe(start);
    controller.pan(held("D"), 16, false);
    expect(raw.scrollX).toBeGreaterThan(start);
    const afterD = raw.scrollX;
    controller.pan(held("RIGHT"), 16);
    expect(raw.scrollX).toBeGreaterThan(afterD);
  });

  it("keeps fit mode during idle frames and resets to the starting base view", () => {
    const { raw, controller } = setup();
    controller.fitMap();
    const keys = Object.fromEntries(
      ["A", "D", "W", "S", "LEFT", "RIGHT", "UP", "DOWN"].map((key) => [
        key,
        { isDown: false },
      ]),
    );
    controller.pan(
      keys as unknown as Record<string, Phaser.Input.Keyboard.Key>,
      16,
    );
    raw.width = 900;
    raw.height = 560;
    controller.resize();
    expectWholeMap(controller);
    controller.reset();
    expect(raw.zoom).toBe(1);
    expect(controller.center().x).toBeLessThan(view.state.map.width * 20);
  });

  it("reports the current percentage and respects both limits under repeated zoom actions", () => {
    const { raw, controller } = setup();
    controller.reset();
    expect(controller.zoomState()).toEqual({
      percent: 100,
      canZoomIn: true,
      canZoomOut: true,
    });
    for (let i = 0; i < 20; i++) controller.zoomBy(1.1);
    expect(controller.zoomState()).toEqual({
      percent: 160,
      canZoomIn: false,
      canZoomOut: true,
    });
    for (let i = 0; i < 40; i++) controller.zoomBy(0.9);
    expect(controller.zoomState()).toEqual({
      percent: Math.round(raw.zoom * 100),
      canZoomIn: true,
      canZoomOut: false,
    });
    const center = controller.center();
    controller.zoomBy(0.9);
    expect(controller.center()).toEqual(center);
  });

  it("pans by screen delta scaled by zoom and clamps within map bounds", () => {
    const { raw, controller } = setup();
    controller.reset();
    controller.zoomBy(1.5);
    const startX = raw.scrollX;
    const startY = raw.scrollY;
    // Dragging pointer left/up pulls the battlefield right/down (positive scroll).
    controller.panByScreenDelta(-60, -30);
    expect(raw.scrollX).toBeCloseTo(startX + 60 / raw.zoom, 5);
    expect(raw.scrollY).toBeCloseTo(startY + 30 / raw.zoom, 5);
    // Extreme drag stays clamped within camera bounds.
    controller.panByScreenDelta(100_000, 100_000);
    expect(raw.scrollX).toBe(raw.clampX(-100_000));
    expect(raw.scrollY).toBe(raw.clampY(-100_000));
  });

  it("supports edge-scroll panning when no movement keys are held", () => {
    const idleKeys = Object.fromEntries(
      ["A", "D", "W", "S", "LEFT", "RIGHT", "UP", "DOWN"].map((k) => [
        k,
        { isDown: false },
      ]),
    ) as unknown as Record<string, Phaser.Input.Keyboard.Key>;
    const { raw, controller } = setup();
    controller.reset();
    const startX = raw.scrollX;
    const startY = raw.scrollY;
    controller.pan(idleKeys, 16, true, { x: 1, y: -1 });
    expect(raw.scrollX).toBeGreaterThan(startX);
    expect(raw.scrollY).toBeLessThan(startY);
  });
});

describe("camera follow mode", () => {
  function trackedUnit() {
    return view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "harvester",
    )!;
  }

  beforeEach(() => {
    view.started = true;
    const unit = trackedUnit();
    unit.x = 14000;
    unit.y = 10000;
    view.selected = [unit.id];
  });

  it("follows a selected friendly unit as it moves", () => {
    const { controller } = setup(400, 300);
    const unit = trackedUnit();

    controller.reset();
    expect(controller.followState()).toEqual({
      following: false,
      canFollow: true,
    });

    controller.toggleFollow();
    expect(controller.followState().following).toBe(true);
    expect(controller.center()).toEqual({
      x: unit.x * 0.04,
      y: unit.y * 0.04,
    });

    unit.x += 1000;
    controller.updateFollow();

    expect(controller.center().x).toBe(unit.x * 0.04);
  });

  it("allows toggling tracking off and preserves zoom", () => {
    const { controller } = setup(400, 300);
    controller.reset();
    controller.toggleFollow();

    controller.zoomBy(1.1);
    expect(controller.followState().following).toBe(true);

    controller.toggleFollow();
    expect(controller.followState().following).toBe(false);
  });

  it("stops when selection changes or the unit dies", () => {
    const { controller } = setup(400, 300);
    controller.reset();
    controller.toggleFollow();

    view.selected = [];
    controller.updateFollow();
    expect(controller.followState().following).toBe(false);

    view.selected = [trackedUnit().id];
    controller.toggleFollow();
    expect(controller.followState().following).toBe(true);

    trackedUnit().health = 0;
    controller.updateFollow();
    expect(controller.followState()).toEqual({
      following: false,
      canFollow: false,
    });
  });

  it("cancels tracking on manual navigation and reset", () => {
    const { controller } = setup(400, 300);
    controller.reset();
    controller.toggleFollow();

    const keys = Object.fromEntries(
      ["A", "D", "W", "S", "LEFT", "RIGHT", "UP", "DOWN"].map((key) => [
        key,
        { isDown: key === "D" },
      ]),
    );

    controller.pan(
      keys as unknown as Record<string, Phaser.Input.Keyboard.Key>,
      16,
    );
    expect(controller.followState().following).toBe(false);

    controller.toggleFollow();
    controller.fitMap();
    expect(controller.followState().following).toBe(false);

    controller.toggleFollow();
    controller.centerOnScreenPoint({ x: 500, y: 400 });
    expect(controller.followState().following).toBe(false);

    controller.toggleFollow();
    controller.reset();
    expect(controller.followState().following).toBe(false);
  });

  it("does not track buildings or multiple units", () => {
    const { controller } = setup(400, 300);

    view.selected = [1];
    expect(controller.followState().canFollow).toBe(false);
    controller.toggleFollow();
    expect(controller.followState().following).toBe(false);

    view.selected = [trackedUnit().id, 1];
    expect(controller.followState().canFollow).toBe(false);
  });

  it("releases unit follow on middle-mouse screen-delta drag so updateFollow does not snap back", () => {
    const { raw, controller } = setup(400, 300);
    const unit = trackedUnit();
    view.selected = [unit.id];
    controller.toggleFollow();
    expect(controller.followState().following).toBe(true);
    controller.updateFollow();

    controller.panByScreenDelta(-100, -35);
    const pannedX = raw.scrollX;
    const pannedY = raw.scrollY;
    expect(controller.followState().following).toBe(false);

    controller.updateFollow();
    expect(raw.scrollX).toBe(pannedX);
    expect(raw.scrollY).toBe(pannedY);
  });
});

describe("minimap close-up (#602)", () => {
  it("centres on the point and zooms in from the whole-map view to the starting zoom", () => {
    const { raw, controller } = setup();
    controller.reset();
    const start = raw.zoom;
    controller.fitMap();
    expect(raw.zoom).toBeLessThan(start);
    const point = { x: 900, y: 600 };
    controller.closeUpOnScreenPoint(point);
    expect(raw.zoom).toBe(start);
    expect(controller.center()).toEqual(point);
  });

  it("never zooms out: a closer view the player chose is kept", () => {
    const { raw, controller } = setup();
    controller.reset();
    for (let i = 0; i < 20; i++) controller.zoomBy(1.1);
    expect(raw.zoom).toBe(1.6);
    controller.closeUpOnScreenPoint({ x: 1200, y: 800 });
    expect(raw.zoom).toBe(1.6);
    expect(controller.center()).toEqual({ x: 1200, y: 800 });
  });

  it("uses the starting view's zoom in a narrow viewport too", () => {
    const { raw, controller } = setup(400, 600);
    controller.reset();
    const start = raw.zoom;
    expect(start).toBeLessThan(1);
    controller.fitMap();
    controller.closeUpOnScreenPoint({ x: 900, y: 600 });
    expect(raw.zoom).toBe(start);
  });

  it("ends the whole-map fit, so a resize keeps the close-up", () => {
    const { raw, controller } = setup();
    controller.reset();
    const start = raw.zoom;
    controller.fitMap();
    controller.closeUpOnScreenPoint({ x: 900, y: 600 });
    controller.remember();
    raw.width = 900;
    raw.height = 560;
    controller.resize();
    expect(raw.zoom).toBe(start);
  });
});
