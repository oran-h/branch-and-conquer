import { expect, test, type Page } from "@playwright/test";
import { TILE } from "../../packages/shared/src/index";
import { openMoreOrders } from "./menu-helpers";

// Scatter (#756): the button appears for selected infantry in More orders,
// and one press of J sends each selected Sentinel to its own nearby tile.

const soldiers = (page: Page) =>
  page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => ({ id: e.id, x: e.x, y: e.y })),
  );

test("Scatter spreads the selected Sentinels onto their own tiles", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Nothing selected: no Scatter button.
  const scatter = page.locator("#scatter");
  await expect(scatter).toBeHidden();

  // G selects the combat units; the button appears enabled in More orders.
  await page.keyboard.press("KeyG");
  await openMoreOrders(page);
  await expect(scatter).toBeVisible();
  await expect(scatter).toBeEnabled();
  await expect(scatter).toHaveAttribute("aria-keyshortcuts", "J");

  const before = await soldiers(page);
  expect(before.length).toBeGreaterThanOrEqual(3);

  await page.keyboard.press("KeyJ");
  await page.evaluate(() => window.__BAC__!.advance(150));

  const after = await soldiers(page);
  const byId = new Map(before.map((s) => [s.id, s]));
  const tiles = new Set<string>();
  for (const unit of after) {
    const start = byId.get(unit.id)!;
    const moved = Math.hypot(unit.x - start.x, unit.y - start.y);
    // Each Sentinel moved, and no farther than the two-tile bound plus the
    // ordinary arrival slack of its final step.
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThanOrEqual(2 * TILE + TILE);
    tiles.add(`${Math.floor(unit.x / TILE)},${Math.floor(unit.y / TILE)}`);
  }
  expect(tiles.size).toBe(after.length);
  await page.screenshot({ path: info.outputPath("scattered.png") });

  // With only the headquarters selected, the button hides again.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await expect(scatter).toBeHidden();
  expect(errors).toEqual([]);
});

test("the mouse click scatters too, and J typed into a dialog does nothing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.keyboard.press("KeyG");
  await openMoreOrders(page);
  await expect(page.locator("#scatter")).toBeVisible();

  // J while a dialog has the keys is not a battlefield shortcut.
  await page.getByRole("button", { name: "How to play" }).click();
  await page.keyboard.press("KeyJ");
  await page.keyboard.press("Escape");
  // The manual pauses the match while open and closing it restores the
  // previous state on its own, so just wait for the banner to go.
  await expect(page.locator("#paused-banner")).toBeHidden();
  const untouched = await soldiers(page);
  const orders = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.order.type),
  );
  expect(orders.every((type) => type !== "move")).toBe(true);

  // The button itself works with the mouse.
  await page.locator("#scatter").click();
  await page.evaluate(() => window.__BAC__!.advance(150));
  const after = await soldiers(page);
  const byId = new Map(untouched.map((s) => [s.id, s]));
  const tiles = new Set<string>();
  for (const unit of after) {
    const start = byId.get(unit.id)!;
    expect(Math.hypot(unit.x - start.x, unit.y - start.y)).toBeGreaterThan(0);
    tiles.add(`${Math.floor(unit.x / TILE)},${Math.floor(unit.y / TILE)}`);
  }
  expect(tiles.size).toBe(after.length);
  expect(errors).toEqual([]);
});
