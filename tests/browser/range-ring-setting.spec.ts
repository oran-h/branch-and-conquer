import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";

type Ring = { range: number; x: number; y: number };

const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
/** The friendly rings the renderer drew on its last frame. */
const friendlyRings = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/range-rings.ts";
    const { drawnRangeRings } = await import(/* @vite-ignore */ path);
    return drawnRangeRings() as Ring[];
  });
/** The hovered enemy ring the renderer drew on its last frame. */
const enemyRing = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/range-rings.ts";
    const { drawnEnemyHoverRing } = await import(/* @vite-ignore */ path);
    return drawnEnemyHoverRing() as Ring | null;
  });
const storedSettings = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("bac-settings") ?? "{}") as Record<
        string,
        unknown
      >,
  );

/** Starts a paused match with three selected units and a staged enemy hover. */
async function stageRangeRings(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected.length))
    .toBe(3);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const enemy = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    const unit = view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "soldier",
    )!;
    unit.x = hq.x + 4500;
    unit.y = hq.y + 4000;
    unit.order = { type: "idle" };
    unit.movement!.path = [];
    return { id: unit.id, x: unit.x, y: unit.y };
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const where = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    enemy.id,
  );
  expect(where).not.toBeNull();
  await page.mouse.move(where!.x, where!.y);
  await settle(page);
  return { enemy, where: where! };
}

test("range-ring setting hides both rings and survives a reload", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));

  const menu = page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("button", { name: "Settings" }).click();
  const toggle = page.getByRole("checkbox", {
    name: "Show attack range rings",
  });
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(
    "For selected units and the observed enemy under the pointer.",
  );
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).not.toBeChecked();
  expect(await storedSettings(page)).toMatchObject({
    showAttackRangeRings: false,
  });
  await page.keyboard.press("Escape");

  const off = await stageRangeRings(page);
  await expect.poll(() => friendlyRings(page)).toEqual([]);
  await expect.poll(() => enemyRing(page)).toBeNull();
  await page.screenshot({
    path: info.outputPath(`range-rings-off-${info.project.name}.png`),
  });

  await page.locator("#pause-settings").click();
  await expect(toggle).not.toBeChecked();
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toBeChecked();
  expect(await storedSettings(page)).toMatchObject({
    showAttackRangeRings: true,
  });
  await page.getByRole("button", { name: /^Done/ }).click();
  await page.mouse.move(off.where.x, off.where.y);
  await settle(page);
  await expect.poll(() => friendlyRings(page)).toHaveLength(3);
  await expect
    .poll(() => enemyRing(page))
    .toEqual({
      range: DEFINITIONS.soldier.weapon!.range,
      x: off.enemy.x,
      y: off.enemy.y,
    });

  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await menu.getByRole("button", { name: "Settings" }).click();
  await expect(toggle).toBeChecked();
  expect(await storedSettings(page)).toMatchObject({
    showAttackRangeRings: true,
  });
  await page.keyboard.press("Escape");
  const restored = await stageRangeRings(page);
  await expect.poll(() => friendlyRings(page)).toHaveLength(3);
  await expect
    .poll(() => enemyRing(page))
    .toEqual({
      range: DEFINITIONS.soldier.weapon!.range,
      x: restored.enemy.x,
      y: restored.enemy.y,
    });
  await page.screenshot({
    path: info.outputPath(`range-rings-on-${info.project.name}.png`),
  });
  expect(errors).toEqual([]);
});
