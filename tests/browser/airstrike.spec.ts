import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";

/**
 * A disabled ability can mean that its command is queued, before the next
 * simulation tick creates the flight. Pausing freezes that boundary. Advance
 * one exact tick before reading the pass, whether it was queued or active.
 */
async function applyPausedAirstrike(page: Page): Promise<void> {
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.airstrikes),
  ).toHaveLength(1);
}

test("aims from headquarters, cancels for free and flies a three-missile pass", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const airstrike = page.getByRole("button", { name: /^Airstrike/ });
  const target = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(target.x, target.y);
  await expect(airstrike).toBeHidden();
  await page.locator("#production-group-toggle-abilities").click();
  await expect(airstrike).toBeEnabled();
  const before = await page.evaluate(() => window.__BAC__!.snapshot().state);
  await airstrike.click();
  await page.keyboard.press("Escape");
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await airstrike.click();
  await page.mouse.click(target.x, target.y, { button: "right" });
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  const cancelled = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(cancelled.airstrikes).toEqual([]);
  expect(cancelled.entities[0]!.rally).toEqual(before.entities[0]!.rally);
  expect(cancelled.players[0].credits - cancelled.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered,
  );
  await airstrike.click();
  await page.mouse.click(target.x, target.y);
  await expect(airstrike).toBeDisabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await applyPausedAirstrike(page);
  const hits = await page.evaluate(() => {
    const game = window.__BAC__!;
    const s = game.snapshot().state;
    const flight = s.airstrikes[0]!;
    const events: number[] = [];
    while (game.snapshot().state.airstrikes.length) {
      game.advance(1);
      const current = game.snapshot().state;
      for (const e of current.events.filter(
        (e) => e.type === "airstrike-impact" && e.tick === current.tick - 1,
      ))
        events.push(Math.floor(e.to.x / 1000));
    }
    return {
      spent: s.players[0].credits - s.players[0].gathered,
      x: flight.tileX,
      events,
    };
  });
  expect(hits.spent).toBe(
    before.players[0].credits - before.players[0].gathered - 150,
  );
  expect(hits.events).toEqual([hits.x - 1, hits.x, hits.x + 1]);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await airstrike.click();
  await page.mouse.click(target.x, target.y);
  await expect(airstrike).toBeDisabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await applyPausedAirstrike(page);
  await restartFromPause(page);
  const restarted = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(restarted.airstrikes).toEqual([]);
  expect(restarted.commands.filter((c) => c.type === "airstrike")).toEqual([]);
  expect(errors).toEqual([]);
});
