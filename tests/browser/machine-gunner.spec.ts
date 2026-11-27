import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { exploreBattlefield } from "./fog";

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  health: number;
  maxHealth: number;
  movedAt?: number;
  order: { type: string };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);

/** Moves the camera over a world point with the minimap, as a player would. */
async function look(page: Page, point: { x: number; y: number }) {
  const map = (await state(page)).map,
    minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (point.x / (map.width * 1000)) * box.width,
      y: (point.y / (map.height * 1000)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

test("produces a Machine Gunner that holds fire while setting up, then fires", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await exploreBattlefield(page);

  // The tile shows its price and build time; 360 starting credits afford it.
  const button = page.locator("#produce-machine-gunner");
  await expect(button).toContainText("Machine Gunner");
  await expect(button).toContainText("◆ 150");
  await expect(button).toContainText("6 sec");
  await button.click();
  await expect(page.locator("#queue")).toContainText("Machine Gunner");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = new Set((await entities(page)).map((e) => e.id));
  await advance(page, 140);
  const gunner = (await entities(page)).find(
    (e) => !before.has(e.id) && e.owner === 0,
  )!;
  expect(gunner.kind).toBe("machine-gunner");

  // Fixture: once it stands at its rally slot, place one red Sentinel in its
  // range that holds its own fire, and step tick by tick.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect
    .poll(
      async () =>
        (await entities(page)).find((e) => e.id === gunner.id)!.order.type,
      { timeout: 30000 },
    )
    .toBe("idle");
  // Clicks are ignored while paused, so select it while the match runs: frame
  // it away from the centre, read its current screen point, click, then pause.
  await look(page, { x: gunner.x + 2500, y: gunner.y - 1500 });
  const at = await screen(page, gunner.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Machine Gunner");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const targetId = await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const s = view.state;
    const self = s.entities.find((e: { id: number }) => e.id === id);
    // Restart its setup now, as if it had just arrived.
    self.movedAt = s.tick;
    const open = (x: number, y: number) =>
      s.map.terrain[
        Math.floor(y / 1000) * s.map.width + Math.floor(x / 1000)
      ] === 0;
    for (const [dx, dy] of [
      [3000, 0],
      [0, -3000],
      [0, 3000],
      [-3000, 0],
    ]) {
      const x = self.x + dx,
        y = self.y + dy;
      if (!open(x, y)) continue;
      const enemy = {
        ...structuredClone(self),
        id: s.nextId++,
        owner: 1,
        kind: "soldier",
        x,
        y,
        health: 110,
        maxHealth: 110,
        order: { type: "idle" },
        movement: { path: [], pathGoal: "", blockedTicks: 0 },
        weapon: { nextAttack: 1_000_000 },
      };
      delete enemy.movedAt;
      s.entities.push(enemy);
      return enemy.id as number;
    }
    return null;
  }, gunner.id);
  expect(targetId).not.toBeNull();

  // Selected, it reports that it is setting up.
  await expect(page.locator("#selection-description")).toContainText(
    "Setting up",
  );

  // No shot until it is set up, then rapid fire.
  const firstShot = await page.evaluate(
    ({ id, target }) => {
      const game = window.__BAC__!;
      const start = game.snapshot().state.tick;
      for (let i = 0; i < 80; i++) {
        game.advance(1);
        const s = game.snapshot().state;
        if (
          s.events.some(
            (e) => e.type === "shot" && e.entityId === id && e.tick >= start,
          )
        ) {
          const enemy = s.entities.find((e) => e.id === target);
          return { after: s.tick - start, enemyHealth: enemy?.health };
        }
      }
      return null;
    },
    { id: gunner.id, target: targetId! },
  );
  expect(firstShot).not.toBeNull();
  expect(firstShot!.after).toBeGreaterThanOrEqual(30);
  expect(firstShot!.enemyHealth).toBeLessThan(110);
  await expect(page.locator("#selection-description")).not.toContainText(
    "Setting up",
  );

  // Screenshot while it fires, with the camera offset so the gunner is clear
  // of the centre of the view.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await look(page, { x: gunner.x + 2500, y: gunner.y - 1500 });
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/machine-gunner-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
