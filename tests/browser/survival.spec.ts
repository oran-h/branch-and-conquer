import { expect, test, type Page } from "@playwright/test";
import { TWO_RESTART_BUDGET, openGame, ui } from "./keyboard-match";
import { startMode } from "./menu-helpers";

/** Advances `ticks` ticks, destroying red wave units after every chunk. */
const advanceClearingWaves = (page: Page, ticks: number) =>
  page.evaluate(async (ticks) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    for (let done = 0; done < ticks && view.state.outcome === "playing";) {
      done += window.__BAC__!.advance(100).advanced || 100;
      for (const e of view.state.entities)
        if (e.owner === 1 && e.kind !== "headquarters") e.health = 0;
    }
    return view.state.outcome as string;
  }, ticks);

test("Survival starts from the main menu, counts down the waves and ends on the result screen", async ({
  page,
}, info) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  const hud = page.locator("#survival-hud");
  await expect(hud).toBeHidden();

  await startMode(page, "survival");
  await expect(hud).toBeVisible();
  await expect(page.locator("#survival-wave")).toHaveText(
    /^Wave 1\/3 in [01]:\d\d$/,
  );
  await expect(page.locator("#operation-mode")).toHaveText("SURVIVAL");
  const start = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(start.mode).toBe("survival");
  expect(
    start.entities.filter((e) => e.owner === 1).map((e) => e.kind),
  ).toEqual(["headquarters"]);
  await page.screenshot({
    path: `output/playwright/survival-hud-${info.project.name}.png`,
    clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: 80 },
  });

  // The first wave arrives on schedule and is produced at the red base.
  await page.evaluate(() => window.__BAC__!.advance(1300));
  await expect(page.locator("#survival-wave")).toHaveText(/^Wave 2\/3 in /);
  await expect
    .poll(() =>
      page.evaluate(() => window.__BAC__!.snapshot().state.players[1].produced),
    )
    .toBeGreaterThan(0);

  // Clearing every wave wins the run.
  expect(await advanceClearingWaves(page, 20_000)).toBe("blue");
  await ui(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-description")).toHaveText(
    "You survived all 3 waves. The field is yours.",
  );
  await expect(page.locator("#result-bests")).toBeHidden();
  await expect(page.locator("#result-eyebrow")).toHaveText("SURVIVAL COMPLETE");

  // Play again repeats Survival; the main menu's skirmish has no wave counter.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(hud).toBeVisible();
  await expect(page.locator("#survival-wave")).toHaveText(/^Wave 1\/3 in /);
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Main menu" }).click();
  // Leaving an unfinished match asks for confirmation since #744, and the
  // menu keeps Survival selected, so pick Skirmish explicitly (#870).
  await page.locator("#leave-match-confirm").click();
  await startMode(page, "skirmish");
  await expect(hud).toBeHidden();
  await expect(page.locator("#operation-mode")).toHaveText("SKIRMISH");
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.mode),
  ).toBeUndefined();
  expect(errors).toEqual([]);
});
