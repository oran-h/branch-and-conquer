import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { Point } from "../../packages/shared/src";
import type * as SessionModule from "../../apps/web/src/game/session";
import type * as SimulationModule from "../../packages/simulation/src";
import type * as BridgesModule from "../../packages/simulation/src/systems/bridges";
import { acceptedCommands } from "./keyboard-match";

const TILE = 1000;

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
    await expect
      .poll(async () => {
        await page.evaluate(() => window.__BAC__!.advance(30));
        return (await bridge()).health;
      })
      .toBeLessThan(250);
    expect((await bridge()).health).toBeGreaterThan(0);
    await drawn(page);
    await capture(page, centre, "damaged");

    // Collapse.
    await expect
      .poll(async () => {
        await page.evaluate(() => window.__BAC__!.advance(30));
        return (await bridge()).health;
      })
      .toBe(0);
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
  let farthest = 0;
  await expect
    .poll(
      async () => {
        await page.evaluate(() => window.__BAC__!.advance(20));
        const at = await positionOf(page, tank);
        expect(at.terrain).not.toBe(2);
        farthest = Math.max(farthest, Math.abs(at.y - start.y));
        return farthest;
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(3 * TILE);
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
  const onSpan = async () => {
    const at = await positionOf(page, ship);
    const tileX = Math.floor(at.x / TILE),
      tileY = Math.floor(at.y / TILE);
    return tileX >= 26 && tileX <= 27 && tileY >= 7 && tileY <= 8;
  };
  await expect
    .poll(async () => {
      await page.evaluate(() => window.__BAC__!.advance(2));
      return onSpan();
    })
    .toBe(true);
  await drawn(page);
  await capture(page, bridge, "ship-crossing");

  // ...and out the other side.
  await expect
    .poll(async () => {
      await page.evaluate(() => window.__BAC__!.advance(10));
      return (await positionOf(page, ship)).y;
    })
    .toBeGreaterThan(10 * TILE);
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
