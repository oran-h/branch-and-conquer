import { expect, test, type Page } from "@playwright/test";
import {
  KEYBOARD_TEST_BUDGET,
  focusBody,
  openGame,
  ui,
} from "./keyboard-match";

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

/** Whether each Build button is in its pressed (placing) state. */
const pressed = (page: Page) =>
  page.evaluate(() =>
    ["turret", "sniper-tower", "port"].map(
      (kind) =>
        document
          .getElementById(`build-${kind}`)!
          .getAttribute("aria-pressed") === "true",
    ),
  );

test("F, Q and Z start and cancel building placement like the Build buttons (#127)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);
  const message = page.locator("#message");
  // Keep the pointer off the battlefield: over the map, the placement preview
  // replaces the status line with the hovered site's verdict.
  await message.hover();

  // Nothing selected: F does nothing.
  await page.keyboard.press("KeyF");
  expect(await pressed(page)).toEqual([false, false, false]);

  // Combat units selected: F still does nothing.
  await page.keyboard.press("KeyG");
  await page.keyboard.press("KeyF");
  expect(await pressed(page)).toEqual([false, false, false]);

  // Headquarters selected: each Build button shows its key.
  await page.keyboard.press("KeyH");
  for (const [kind, letter] of [
    ["turret", "F"],
    ["sniper-tower", "Q"],
    ["port", "Z"],
  ] as const) {
    const hint = page.locator(`#build-${kind} kbd`);
    await ui(hint).toBeVisible();
    await expect(hint).toHaveText(letter);
  }

  // F starts Turret placement with the button's hint; F again cancels.
  await page.keyboard.press("KeyF");
  await expect.poll(() => pressed(page)).toEqual([true, false, false]);
  await expect(message).toContainText("Choose a site for the Turret");
  await page.keyboard.press("KeyF");
  await expect.poll(() => pressed(page)).toEqual([false, false, false]);
  await expect(message).toHaveText("Construction cancelled.");

  // Q switches straight to the Sniper Tower, Z to the Port.
  await page.keyboard.press("KeyF");
  await page.keyboard.press("KeyQ");
  await expect.poll(() => pressed(page)).toEqual([false, true, false]);
  await expect(message).toContainText("Choose a site for the Sniper Tower");
  await page.keyboard.press("KeyZ");
  await expect.poll(() => pressed(page)).toEqual([false, false, true]);
  await expect(message).toContainText("Choose a site for the Port");
  await page.keyboard.press("Escape");
  await expect.poll(() => pressed(page)).toEqual([false, false, false]);

  // Holding F (a press plus auto-repeats) starts placement once, without
  // flickering it off again.
  await page.keyboard.down("KeyF");
  await page.keyboard.down("KeyF");
  await page.keyboard.down("KeyF");
  await page.keyboard.up("KeyF");
  await expect.poll(() => pressed(page)).toEqual([true, false, false]);
  await page.keyboard.press("KeyF");
  await expect.poll(() => pressed(page)).toEqual([false, false, false]);

  // Ctrl+F belongs to the browser (find); the game does not start placement.
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyF", key: "f", ctrlKey: true }),
    ),
  );
  await page.waitForTimeout(100);
  expect(await pressed(page)).toEqual([false, false, false]);

  // Unavailable: after a Turret is placed, the shared build cooldown blocks
  // F and Q with the Build button's own reason instead of starting placement.
  // (Tile 13, 37 is the legal Turret site buildings.spec.ts uses.)
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.keyboard.press("KeyF");
  await expect.poll(() => pressed(page)).toEqual([true, false, false]);
  const site = await tilePoint(page, 13, 37);
  await page.mouse.move(site.x, site.y);
  await expect(message).toHaveText("Left click to build the Turret.");
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.filter((e) => e.owner === 0 && e.kind === "turret")
            .length,
      ),
    )
    .toBe(1);
  await message.hover();
  for (const key of ["KeyF", "KeyQ"]) {
    await page.keyboard.press(key);
    await expect(message).toHaveText(/^Next building in \d+ s\.$/);
    expect(await pressed(page)).toEqual([false, false, false]);
  }

  // Paused: F explains why nothing happens.
  await page.keyboard.press("Space");
  await page.keyboard.press("KeyF");
  await expect(message).toHaveText("Resume the match to build.");
  expect(await pressed(page)).toEqual([false, false, false]);

  expect(errors).toEqual([]);
});
