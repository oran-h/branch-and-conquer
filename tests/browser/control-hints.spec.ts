import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectHintUnclipped(page: Page, hint: Locator): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  const metrics = await hint.evaluate((el) => {
    const header = el.closest(".topbar")!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      top: box.top,
      bottom: box.bottom,
      headerTop: header.top,
      headerBottom: header.bottom,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.top).toBeGreaterThanOrEqual(metrics.headerTop - 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.headerBottom + 1);
}

test("shows the next battlefield action without intercepting orders or hiding feedback", async ({
  page,
}) => {
  const hint = page.locator("#control-hint");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(hint).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(hint).toContainText("Click a unit");
  await expectHintUnclipped(page, hint);
  const hintBounds = await hint.boundingBox();
  const gameBounds = await page.locator("#game canvas").boundingBox();
  expect(hintBounds).not.toBeNull();
  expect(gameBounds).not.toBeNull();
  // Control hint sits in the top bar above the battlefield, never covering the map.
  expect(hintBounds!.y + hintBounds!.height).toBeLessThanOrEqual(
    gameBounds!.y + 1,
  );
  const point = {
    x: gameBounds!.x + gameBounds!.width / 2,
    y: gameBounds!.y + gameBounds!.height / 2,
  };

  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect(hint).toContainText("an enemy to attack");
  await expectHintUnclipped(page, hint);
  await page.getByRole("button", { name: "Attack move" }).click();
  await expect(hint).toContainText("destination to attack-move");
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await expect(hint).toContainText("an enemy to attack");

  // Changing selection during attack-move leaves it armed with no mobile units.
  await page.getByRole("button", { name: "Attack move" }).click();
  await page.locator("#home").click();
  await expect(hint).toContainText("Esc to leave attack-move");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("Click a unit");

  await page.locator("#home").click();
  await expect(hint).toContainText("rally point");
  await page.locator("#airstrike").click();
  await expect(hint).toContainText("center of the airstrike");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");
  await page.locator("#build-turret").click();
  await expect(hint).toContainText("open ground");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");

  await page.getByRole("button", { name: "How to play" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Field manual");
  await expect(hint).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");
  expect(errors).toEqual([]);
});

test("remembers a keyboard user's hint preference through reload and restores it on request", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const toggle = page.locator("#toggle-control-hint");
  const hint = page.locator("#control-hint");
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space", { delay: 120 });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(hint).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(toggle).toHaveAccessibleName("Show control hint");
  await expect(hint).toBeHidden();
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(hint).toBeVisible();
});
