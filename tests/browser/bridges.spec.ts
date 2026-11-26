import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { Point } from "../../packages/shared/src";
import type * as SessionModule from "../../apps/web/src/game/session";
import type * as SimulationModule from "../../packages/simulation/src";
import type * as BridgesModule from "../../packages/simulation/src/systems/bridges";
import { acceptedCommands } from "./keyboard-match";

const TILE = 1000;

/**
 * Tick budgets for `stepUntil`: about five times the ticks each staged scene
 * needed when written (damage ~90, collapse ~175, detour ~50, ship to the
 * span ~42, ship on past it ~47), as simulation ticks rather than a
 * wall-clock deadline.
 */
const DAMAGE_TICKS = 500,
  COLLAPSE_TICKS = 1000,
  DETOUR_TICKS = 300,
  SHIP_TO_SPAN_TICKS = 300,
  SHIP_THROUGH_TICKS = 250;

/** Screen position of a world point, scaled from the two headquarters. */
async function screenOf(page: Page, point: Point): Promise<Point> {
  return page.evaluate(({ x, y }) => {
    const game = window.__BAC__!;
    const [a, b] = game
      .snapshot()
      .state.entities.filter((e) => e.kind === "headquarters");
    const near = game.screenPoint(a!.id)!;
    const far = game.screenPoint(b!.id)!;
    const scale = (far.x - near.x) / (b!.x - a!.x);
    return { x: near.x + (x - a!.x) * scale, y: near.y + (y - a!.y) * scale };
  }, point);
}

async function drawn(page: Page): Promise<void> {
  await page.evaluate(() => window.__BAC__!.advance(1));
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
}

/** What `stepUntil` checks after each tick, read in the page. */
type Probe =
  /** A unit stands on a tile within the rectangle (inclusive). */
  | {
      kind: "on-tiles";
      id: number;
      from: { tileX: number; tileY: number };
      to: { tileX: number; tileY: number };
    }
  /** The bridge at `index` in `state.bridges` has at most `health` left. */
  | { kind: "bridge-health"; index: number; health: number }
  /**
   * A ground unit has moved at least `distance` along y from `startY`
   * without ever standing on water (the run fails at once if it does).
   */
  | { kind: "detour"; id: number; startY: number; distance: number }
  /** A unit is further south than `y` (its y is greater). */
  | { kind: "south-of"; id: number; y: number };

/**
 * Advances the match one tick at a time, checking `probe` before the first
 * tick and after each one, for at most `maxTicks`. The loop runs inside one
 * `page.evaluate`, so no animation frame advances the match in between: the
 * result depends only on simulation ticks, never on how fast the browser
 * renders. Fails with the probe and tick count if it is never met.
 */
async function stepUntil(page: Page, probe: Probe, maxTicks: number) {
  const result = await page.evaluate(
    ({ probe, maxTicks }) => {
      const game = window.__BAC__!;
      const check = (): string | boolean => {
        const { state } = game.snapshot();
        if (probe.kind === "bridge-health")
          return state.bridges[probe.index]!.health <= probe.health;
        const unit = state.entities.find((e) => e.id === probe.id);
        if (!unit) return `unit ${probe.id} is gone`;
        if (probe.kind === "south-of") return unit.y > probe.y;
        const tileX = Math.floor(unit.x / 1000),
          tileY = Math.floor(unit.y / 1000);
        if (probe.kind === "on-tiles")
          return (
            tileX >= probe.from.tileX &&
            tileX <= probe.to.tileX &&
            tileY >= probe.from.tileY &&
            tileY <= probe.to.tileY
          );
        if (state.map.terrain[tileY * state.map.width + tileX] === 2)
          return `unit ${probe.id} drove onto water at (${tileX}, ${tileY})`;
        return Math.abs(unit.y - probe.startY) >= probe.distance;
      };
      for (let ticks = 0; ; ticks++) {
        const met = check();
        if (met === true) return { met: true, ticks };
        if (met !== false) return { met: false, ticks, reason: met };
        if (ticks >= maxTicks)
          return { met: false, ticks, reason: "tick limit reached" };
        if (game.advance(1).advanced !== 1)
          return { met: false, ticks, reason: "the match stopped advancing" };
      }
    },
    { probe, maxTicks },
  );
  expect(
    result,
    `${JSON.stringify(probe)} within ${maxTicks} ticks`,
  ).toMatchObject({ met: true });
  return result.ticks;
}

/** A screenshot of the area around `centre`, attached to the report. */
async function capture(page: Page, centre: Point, name: string) {
  const at = await screenOf(page, centre);
  const path = test.info().outputPath(`bridge-${name}.png`);
  await page.screenshot({
    path,
    clip: { x: at.x - 220, y: at.y - 160, width: 440, height: 320 },
  });
  await test.info().attach(name, { path, contentType: "image/png" });
}

// Bridge 1 of Verdant Divide (the north flank bridge) and of the generated
// map for seed 2, whose river is drawn procedurally rather than baked.
for (const { battlefield, url } of [
  { battlefield: "verdant-divide", url: "/" },
  { battlefield: "random", url: "/?seed=2" },
] as const)
  test(`${battlefield}: a bridge is targeted with J, damaged, and drawn broken after it collapses`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page
      .getByRole("combobox", { name: "Battlefield", exact: true })
      .selectOption(battlefield);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__?.viewDrawn());

    // Stage: blue has explored the map and has a Tank on open ground about
    // three tiles from the bridge.
    const staged = await page.evaluate(async () => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      const { map } = view.state;
      const span = view.state.bridges[0]!;
      view.state.explored[0]!.fill(1);
      const distance = (tile: number) =>
        Math.min(
          ...span.tiles.map((t) =>
            Math.max(
              Math.abs((t % map.width) - (tile % map.width)),
              Math.abs(
                Math.floor(t / map.width) - Math.floor(tile / map.width),
              ),
            ),
          ),
        );
      const post = map.terrain
        .map((terrain, tile) => ({ terrain, tile, d: distance(tile) }))
        .filter((t) => t.terrain === 0 && t.d === 3)[0]!.tile;
      const tank = structuredClone(
        view.state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!,
      );
      Object.assign(tank, {
        id: view.state.nextId++,
        kind: "tank",
        x: (post % map.width) * 1000 + 500,
        y: Math.floor(post / map.width) * 1000 + 500,
        health: 450,
        maxHealth: 450,
        shield: 0,
        maxShield: 0,
        order: { type: "idle" },
        path: [],
        pathGoal: "",
        waypoints: [],
      });
      view.state.entities.push(tank);
      view.selected = [tank.id];
      const first = span.tiles[0]!;
      return {
        tankId: tank.id,
        tile: first,
        onBridge: {
          x: (first % map.width) * 1000 + 500,
          y: Math.floor(first / map.width) * 1000 + 500,
        },
        centre: { x: span.x, y: span.y },
        width: map.width,
        height: map.height,
      };
    });
    const { centre } = staged;

    // Centre the camera on the bridge through the minimap.
    const minimap = (await page.locator("#minimap").boundingBox())!;
    await page.mouse.click(
      minimap.x + (minimap.width * centre.x) / (staged.width * TILE),
      minimap.y + (minimap.height * centre.y) / (staged.height * TILE),
    );
    await drawn(page);
    await capture(page, centre, "intact");

    // J arms Demolish bridge; hovering highlights the span; a click orders it.
    const button = page.locator("#demolish-bridge");
    await expect(button).toBeVisible();
    await page.keyboard.press("j");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const onBridge = await screenOf(page, staged.onBridge);
    await page.mouse.move(onBridge.x, onBridge.y);
    await drawn(page);
    await capture(page, centre, "targeted");
    await page.mouse.click(onBridge.x, onBridge.y);
    await expect
      .poll(async () => (await acceptedCommands(page)).at(-1))
      .toBe("attack-bridge");
    await expect(button).toHaveAttribute("aria-pressed", "false");

    const bridge = () =>
      page.evaluate((tile) => {
        const { state } = window.__BAC__!.snapshot();
        const span = state.bridges[0]!;
        return { health: span.health, terrain: state.map.terrain[tile] };
      }, staged.tile);

    // A few Tank shots in: damaged, still standing.
    await stepUntil(
      page,
      { kind: "bridge-health", index: 0, health: 249 },
      DAMAGE_TICKS,
    );
    expect((await bridge()).health).toBeGreaterThan(0);
    await drawn(page);
    await capture(page, centre, "damaged");

    // Collapse.
    await stepUntil(
      page,
      { kind: "bridge-health", index: 0, health: 0 },
      COLLAPSE_TICKS,
    );
    expect((await bridge()).health).toBe(0);
    expect((await bridge()).terrain).toBe(2);
    await drawn(page);
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.__BAC__!.eventFeed().map((line) => line.text),
        ),
      )
      .toContain("Bridge destroyed");
    await capture(page, centre, "broken");
    // The splash has faded; the broken bridge stays.
    await page.evaluate(() => window.__BAC__!.advance(60));
    await drawn(page);
    await capture(page, centre, "broken-later");
    expect(
      await page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
            ?.order.type,
        staged.tankId,
      ),
    ).toBe("idle");
    expect(errors).toEqual([]);
  });

/** Source modules for staging, served by Vite like the game's own. */
const modules = {
  simulation:
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/"),
  bridges:
    "/@fs/" +
    resolve("packages/simulation/src/systems/bridges.ts").replaceAll("\\", "/"),
};

/** Verdant Divide's north flank bridge (tiles x26-27, y7-8) and its river. */
const NORTH_BRIDGE = { tileX: 26, tileY: 7 };
const tileCentre = (tileX: number, tileY: number): Point => ({
  x: tileX * TILE + TILE / 2,
  y: tileY * TILE + TILE / 2,
});

/** Starts Verdant Divide with every tile explored by blue. */
async function startVerdant(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Battlefield", exact: true })
    .selectOption("verdant-divide");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.evaluate(async () => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ sessionPath
    );
    view.state.explored[0]!.fill(1);
  });
  return errors;
}

/** Spawns a blue unit of `kind` at a tile centre and selects it alone. */
async function stageUnit(page: Page, kind: string, at: Point) {
  return page.evaluate(
    async ({ kind, at, modules }) => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      const { spawnEntity }: typeof SimulationModule = await import(
        /* @vite-ignore */ modules.simulation
      );
      const unit = spawnEntity(
        view.state,
        kind as Parameters<typeof spawnEntity>[1],
        0,
        at,
      );
      view.selected = [unit.id];
      return unit.id;
    },
    { kind, at, modules },
  );
}

/** Collapses the north flank bridge at once, as the last shot on it would. */
async function collapseNorthBridge(page: Page) {
  await page.evaluate(
    async ({ modules, tile }) => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      const { bridgeAt, damageBridge }: typeof BridgesModule = await import(
        /* @vite-ignore */ modules.bridges
      );
      const span = bridgeAt(view.state, tile.tileX, tile.tileY)!;
      damageBridge(view.state, span, span.health, 0);
    },
    { modules, tile: NORTH_BRIDGE },
  );
}

/** Centres the camera on a world point through the minimap. */
async function centreOn(page: Page, point: Point) {
  const size = await page.evaluate(() => {
    const { map } = window.__BAC__!.snapshot().state;
    return { width: map.width * 1000, height: map.height * 1000 };
  });
  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * point.x) / size.width,
    minimap.y + (minimap.height * point.y) / size.height,
  );
  await drawn(page);
}

const positionOf = (page: Page, id: number) =>
  page.evaluate((id) => {
    const { state } = window.__BAC__!.snapshot();
    const unit = state.entities.find((e) => e.id === id)!;
    return {
      x: unit.x,
      y: unit.y,
      terrain:
        state.map.terrain[
          Math.floor(unit.y / 1000) * state.map.width +
            Math.floor(unit.x / 1000)
        ],
    };
  }, id);

test("a ground unit's route over a bridge is cut when it collapses, and it detours", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await startVerdant(page);
  const bridge = tileCentre(27, 8);
  const goal = tileCentre(31, 7);
  const tank = await stageUnit(page, "tank", tileCentre(23, 7));
  await centreOn(page, bridge);

  // A right click across the river: the route runs over the bridge.
  const target = await screenOf(page, goal);
  await page.mouse.click(target.x, target.y, { button: "right" });
  await expect
    .poll(async () => (await acceptedCommands(page)).at(-1))
    .toBe("move");
  await page.evaluate(() => window.__BAC__!.advance(4));
  await drawn(page);
  const start = await positionOf(page, tank);
  expect(start.x).toBeLessThan(26 * TILE);
  await capture(page, bridge, "route-planned");

  // The bridge falls before the Tank reaches it: no ground unit is on it.
  await collapseNorthBridge(page);
  await drawn(page);
  await capture(page, bridge, "route-cut");

  // It turns away along the west bank instead of driving into the river.
  await stepUntil(
    page,
    { kind: "detour", id: tank, startY: start.y, distance: 3 * TILE + 1 },
    DETOUR_TICKS,
  );
  const detour = await positionOf(page, tank);
  expect(detour.x).toBeLessThan(26 * TILE);
  await centreOn(page, detour);
  await capture(page, detour, "route-detour");
  expect(
    await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
          ?.order.type,
      tank,
    ),
  ).toBe("move");
  expect(errors).toEqual([]);
});

test("a ship sails through where a collapsed bridge stood", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await startVerdant(page);
  const bridge = tileCentre(27, 8);
  await collapseNorthBridge(page);
  const ship = await stageUnit(page, "gunboat", tileCentre(26, 4));
  await centreOn(page, bridge);
  // Once the collapse splash has faded, framed between the ship and the gap.
  await page.evaluate(() => window.__BAC__!.advance(60));
  await drawn(page);
  await capture(page, tileCentre(27, 6), "ship-approach");

  const goal = await screenOf(page, tileCentre(26, 11));
  await page.mouse.click(goal.x, goal.y, { button: "right" });
  await expect
    .poll(async () => (await acceptedCommands(page)).at(-1))
    .toBe("move");

  // On the former bridge tiles...
  await stepUntil(
    page,
    {
      kind: "on-tiles",
      id: ship,
      from: { tileX: 26, tileY: 7 },
      to: { tileX: 27, tileY: 8 },
    },
    SHIP_TO_SPAN_TICKS,
  );
  await drawn(page);
  await capture(page, bridge, "ship-crossing");

  // ...and out the other side.
  await stepUntil(
    page,
    { kind: "south-of", id: ship, y: 10 * TILE },
    SHIP_THROUGH_TICKS,
  );
  await drawn(page);
  await capture(page, bridge, "ship-through");
  expect(errors).toEqual([]);
});

for (const battlefield of [
  "verdant-divide",
  "copper-spring",
  "alpine-spring",
  "random",
] as const)
  test(`${battlefield} still renders its whole battlefield`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page
      .getByRole("combobox", { name: "Battlefield", exact: true })
      .selectOption(battlefield);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__?.viewDrawn());
    await page.evaluate(async () => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      view.state.explored[0]!.fill(1);
    });
    await page.locator("#fit-map").click();
    await drawn(page);
    const path = info.outputPath(`${battlefield}.png`);
    await page.screenshot({ path });
    await info.attach(battlefield, { path, contentType: "image/png" });
    expect(errors).toEqual([]);
  });
