import { expect, test } from "@playwright/test";

test("issues and stops a patrol through the command panel", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const button = page.getByRole("button", { name: "Patrol", exact: true });
  const stop = page.getByRole("button", { name: /^Stop/ });
  const description = page.locator("#selection-description");
  await expect(button).toBeDisabled();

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
  await stop.click();
  await expect(description).toHaveText(/Holding position/);
});
