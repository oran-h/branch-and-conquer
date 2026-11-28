import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src";
import { clickCanvasAt } from "./canvas-input";

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

test("the Scout can be selected directly and stays out of army and drag selections", async ({
  page,
}) => {
  await page.goto("/?seed=2026");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  await page.evaluate(() => window.__BAC__!.advance(600));
  await page.locator("#produce-scout").click();
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    DEFINITIONS.scout.buildTicks + 1,
  );

  const ids = await page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const owned = state.entities.filter((entity) => entity.owner === 0);
    return {
      scout: owned.find((entity) => entity.kind === "scout")!.id,
      soldiers: owned
        .filter((entity) => entity.kind === "soldier")
        .map((entity) => entity.id),
    };
  });
  expect(ids.soldiers.length).toBeGreaterThan(0);
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const scoutPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids.scout,
  );
  await clickCanvasAt(page, scoutPoint);
  await expect.poll(() => selected(page)).toEqual([ids.scout]);
  await expect(page.locator("#selection-title")).toHaveText("Scout");

  // Stop so the same rectangle can be reused for both native drags.
  await page.keyboard.press("x");
  await page.waitForFunction(
    (id) =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((entity) => entity.id === id)?.order.type ===
      "idle",
    ids.scout,
  );
  const points = await page.evaluate(
    (ids) => ids.map((id) => window.__BAC__!.screenPoint(id)!),
    [ids.scout, ...ids.soldiers],
  );
  const left = Math.min(...points.map((point) => point.x)) - 10;
  const right = Math.max(...points.map((point) => point.x)) + 10;
  const top = Math.min(...points.map((point) => point.y)) - 10;
  const bottom = Math.max(...points.map((point) => point.y)) + 10;
  const drag = async () => {
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move(right, bottom, { steps: 6 });
    await page.mouse.up();
  };

  await drag();
  await expect
    .poll(() => selected(page))
    .toEqual(expect.arrayContaining(ids.soldiers));
  expect(await selected(page)).not.toContain(ids.scout);

  await clickCanvasAt(page, points[0]!);
  await expect.poll(() => selected(page)).toEqual([ids.scout]);
  await page.keyboard.down("Shift");
  await drag();
  await page.keyboard.up("Shift");
  await expect
    .poll(() => selected(page))
    .toEqual(expect.arrayContaining(ids.soldiers));
  expect(await selected(page)).not.toContain(ids.scout);

  await page.locator("#select-army").click();
  await expect.poll(() => selected(page)).toEqual(ids.soldiers);
});
