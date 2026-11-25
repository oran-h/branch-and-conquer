import { expect, test, type Page } from "@playwright/test";
import type { Point } from "../../packages/shared/src";
import type * as SessionModule from "../../apps/web/src/game/session";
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
