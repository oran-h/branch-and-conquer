import { expect, test } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";
import { openMoreOrders } from "./menu-helpers";

test("issues and stops a patrol through the command panel", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const button = page.getByRole("button", { name: "Patrol", exact: true });
  const stop = page.getByRole("button", { name: /^Stop/ });
  const description = page.locator("#selection-description");
  await expect(button).toBeHidden();

  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(button).toBeEnabled();

  await button.click();
  await page.mouse.click(soldier.x, soldier.y);
  await expect(page.locator("#message")).toHaveText(
    "Choose a different tile to patrol.",
  );

  await button.click();
  await page.mouse.click(soldier.x + 3 * 40, soldier.y);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Step the actual engine while paused so software WebGL frame rate does not
  // determine how far the unit travels before the assertion deadline.
  await page.evaluate(() => {
    const game = window.__BAC__!;
    for (let tick = 0; tick < 80; tick++) {
      const order = game
        .snapshot()
        .state.entities.find(({ id }) => id === 3)?.order;
      if (order?.type === "patrol" && order.returning) return;
      game.advance(1);
    }
  });
  await expect(description).toHaveText("Patrolling · returning");
  await page.getByRole("button", { name: /^Resume/ }).click();
  await openMoreOrders(page);
  await stop.click();
  await expect(description).toHaveText(/Standing by/);
});

test("a minimap right-click cancels patrol targeting without ordering a move (#380)", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const button = page.getByRole("button", { name: "Patrol", exact: true });
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");

  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.72, y: box.height * 0.45 },
  });
  await expect(button).toHaveAttribute("aria-pressed", "false");

  // Step the engine while paused so any command the click queued is applied
  // before checking that the Sentinel received no move or patrol order.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const order = await page.evaluate(() => {
    const game = window.__BAC__!;
    game.advance(3);
    return game.snapshot().state.entities.find(({ id }) => id === 3)!.order
      .type;
  });
  expect(order).not.toBe("move");
  expect(order).not.toBe("patrol");

  // The next battlefield click selects instead of starting a stale patrol.
  await resumeMatch(page);
  await clickCanvasAt(page, { x: soldier.x + 3 * 40, y: soldier.y });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const after = await page.evaluate(
    () =>
      window.__BAC__!.snapshot().state.entities.find(({ id }) => id === 3)!
        .order.type,
  );
  expect(after).not.toBe("patrol");
});
