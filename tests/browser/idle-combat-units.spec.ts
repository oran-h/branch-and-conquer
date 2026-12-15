import { expect, test, type Page } from "@playwright/test";

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

const selected = async (page: Page) => (await snapshot(page)).selected;

test("Shift+G selects idle reinforcements without changing active orders", async ({
  page,
}) => {
  test.setTimeout(90000);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");

  const button = page.locator("#select-idle-combat");
  const counter = page.locator("#idle-combat-count");

  await expect(button).toBeDisabled();

  await page.getByRole("button", { name: "Start skirmish" }).click();

  await page.waitForFunction(
    () =>
      window.__BAC__?.viewDrawn() && window.__BAC__!.snapshot().state.tick > 2,
  );

  const initialCount = Number(await counter.textContent());
  expect(initialCount).toBeGreaterThanOrEqual(3);
  await expect(button).toBeEnabled();

  // Both combat-selection actions sit side-by-side inside the sidebar row.
  const armyBox = await page.locator("#select-army").boundingBox();
  const idleBox = await button.boundingBox();
  const sidebarBox = await page.locator("aside.sidebar").boundingBox();
  const viewport = page.viewportSize();

  expect(armyBox).not.toBeNull();
  expect(idleBox).not.toBeNull();
  expect(sidebarBox).not.toBeNull();
  expect(viewport).not.toBeNull();

  expect(Math.abs(idleBox!.y - armyBox!.y)).toBeLessThanOrEqual(2);
  expect(idleBox!.x).toBeGreaterThanOrEqual(armyBox!.x + armyBox!.width - 1);
  expect(idleBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x - 1);
  expect(idleBox!.x + idleBox!.width).toBeLessThanOrEqual(
    sidebarBox!.x + sidebarBox!.width + 1,
  );
  expect(idleBox!.y + idleBox!.height).toBeLessThanOrEqual(viewport!.height);

  const initial = await snapshot(page);
  const soldier = initial.state.entities.find(
    (entity) =>
      entity.owner === 0 &&
      entity.kind === "soldier" &&
      entity.order.type === "idle",
  );

  expect(soldier).toBeDefined();
  const movingId = soldier!.id;

  // Select one idle Sentinel.
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    movingId,
  );

  await page.mouse.click(point.x, point.y);
  await expect.poll(() => selected(page)).toEqual([movingId]);

  // Send it ahead through normal battlefield input.
  const canvas = await page.locator("#game canvas").boundingBox();
  expect(canvas).not.toBeNull();

  const destination = {
    x: Math.min(canvas!.x + canvas!.width - 40, point.x + 260),
    y: Math.min(canvas!.y + canvas!.height - 40, point.y + 90),
  };

  await page.mouse.click(destination.x, destination.y, {
    button: "right",
  });

  const orderType = async () =>
    (await snapshot(page)).state.entities.find(
      (entity) => entity.id === movingId,
    )?.order.type;

  await expect.poll(orderType).toBe("move");

  // The moving unit must leave the idle count.
  await expect
    .poll(async () => Number(await counter.textContent()))
    .toBe(initialCount - 1);

  // Shift+G selects reinforcements, excluding the moving unit.
  await page.keyboard.press("Shift+KeyG");

  await expect.poll(() => selected(page)).not.toContain(movingId);

  const idleSelection = await selected(page);
  expect(idleSelection).toHaveLength(initialCount - 1);

  // Ordinary G continues to select every available combat unit.
  await page.keyboard.press("KeyG");

  await expect.poll(() => selected(page)).toContain(movingId);

  // The button performs the same selection as Shift+G.
  await button.click();

  await expect.poll(() => selected(page)).toEqual(idleSelection);

  // Selection must not change the existing movement order.
  expect(await orderType()).toBe("move");
  expect(errors).toEqual([]);
});
