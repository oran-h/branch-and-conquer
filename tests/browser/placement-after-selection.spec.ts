import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, focusBody, openGame } from "./keyboard-match";

// #558: building placement must end when the Build button of the building
// being placed is hidden, which on this panel happens as soon as the
// headquarters stops being the whole selection.

/** Screen position of a tile centre, from the headquarters and a Sentinel. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!; // blue headquarters
      const b = s.entities.find((e) => e.id === 3)!; // a blue Sentinel
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

const blueTurrets = (page: Page) =>
  page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.filter((e) => e.owner === 0 && e.kind === "turret")
        .length,
  );

const credits = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.players[0].credits);

async function start(page: Page) {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await focusBody(page);
  // Keep the pointer off the battlefield, so the placement preview does not
  // replace the status line with the hovered site's verdict.
  await page.locator("#message").hover();
  return errors;
}

test("selecting units ends Turret placement, so a click on a legal site builds nothing (#558)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await start(page);
  const message = page.locator("#message");

  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyF");
  await expect(message).toContainText("Choose a site for the Turret");

  // Selecting the combat units hides the Build buttons and ends placement.
  await page.keyboard.press("KeyG");
  await expect(page.locator("#build-turret")).toBeHidden();
  await expect(message).toHaveText("Construction cancelled.");

  // A left click on the legal site (the one buildings.spec.ts uses) is now an
  // ordinary click: no Turret, no credits spent.
  const before = await credits(page);
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await page.mouse.click(site.x, site.y);
  await page.evaluate(() => window.__BAC__!.advance(2));
  expect(await blueTurrets(page)).toBe(0);
  expect(await credits(page)).toBeGreaterThanOrEqual(before);
  await expect(message).not.toHaveText("Turret under construction.");
  expect(errors).toEqual([]);
});

test("every building's placement ends when the headquarters is deselected (#558)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await start(page);
  const message = page.locator("#message");
  for (const [key, name] of [
    ["KeyF", "Turret"],
    ["KeyQ", "Sniper Tower"],
    ["KeyZ", "Port"],
  ] as const) {
    await page.keyboard.press("KeyH");
    await page.keyboard.press(key);
    await expect(message).toContainText(`Choose a site for the ${name}`);
    await page.keyboard.press("KeyG");
    await expect(message).toHaveText("Construction cancelled.");
    // Selecting the headquarters again does not bring placement back.
    await page.keyboard.press("KeyH");
    await expect(page.locator("#build-turret")).toBeVisible();
    await expect(page.locator(".build-button.active")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("placement stays armed while the headquarters stays selected, and still builds (#558 control)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await start(page);
  const message = page.locator("#message");

  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyF");
  // Selecting the headquarters again keeps the same selection.
  await page.keyboard.press("KeyH");
  await expect(message).toContainText("Choose a site for the Turret");
  await expect(page.locator("#build-turret")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await expect(message).toHaveText("Left click to build the Turret.");
  await page.mouse.click(site.x, site.y);
  await expect.poll(() => blueTurrets(page)).toBe(1);
  await expect(message).toHaveText("Turret under construction.");
  expect(errors).toEqual([]);
});

test("hiding the Buildings tab cancels Turret placement and blocks purchase, while keeping it open still builds (#558)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await start(page);
  const message = page.locator("#message");

  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-turret").click();
  await expect(message).toContainText("Choose a site for the Turret");
  await expect(page.locator("#build-turret")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Switching to Infantry hides #build-turret and cancels armed placement.
  await page.locator("#production-group-toggle-infantry").click();
  await expect(page.locator("#build-turret")).toBeHidden();
  await expect(message).toHaveText("Construction cancelled.");

  const before = await credits(page);
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await page.mouse.click(site.x, site.y);
  await page.evaluate(() => window.__BAC__!.advance(2));
  expect(await blueTurrets(page)).toBe(0);
  expect(await credits(page)).toBeGreaterThanOrEqual(before);

  // Positive control: keeping the Buildings tab open lets placement build.
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-turret")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.locator("#build-turret").click();
  await expect(message).toContainText("Choose a site for the Turret");
  await page.mouse.move(site.x, site.y);
  await page.mouse.click(site.x, site.y);
  await expect.poll(() => blueTurrets(page)).toBe(1);
  await expect(message).toHaveText("Turret under construction.");
  expect(errors).toEqual([]);
});
