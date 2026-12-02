import { expect, test, type Page } from "@playwright/test";
import type { GameState } from "../../packages/shared/src";
import {
  createLaboratory,
  hashState,
} from "../../packages/simulation/src/index";
import { playLaboratory } from "../../packages/computer-ai/src/index";
import { openGame, ui } from "./keyboard-match";

// Combat laboratory (#629): build two squads from the main menu, watch the
// fight, and rerun it. The fight on screen must be the headless fight.

/** Plays the fight to its end through the development hook. */
const playToEnd = (page: Page) =>
  page.evaluate(() => {
    // The laboratory's tick limit is 3,600 ticks; a few more steps than that
    // means the fight is not advancing at all.
    for (
      let step = 0;
      step < 10 && window.__BAC__!.snapshot().state.outcome === "playing";
      step++
    )
      window.__BAC__!.advance(500);
    return window.__BAC__!.snapshot().state as GameState;
  });

test("the combat laboratory builds two squads, plays the fight and reruns it identically", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  await page.locator("#menu-tools-toggle").click();
  const open = page.locator("#start-laboratory");
  await ui(open).toBeEnabled();
  await open.click();
  const dialog = page.locator("#laboratory-dialog");
  await expect(dialog).toBeVisible();

  // Blue: Tank, Tank → Tank, Grenadier. Red keeps its six Sentinels.
  await dialog
    .getByRole("button", { name: "Remove Tank 2 from the blue squad" })
    .click();
  await dialog
    .getByRole("button", { name: "Add Grenadier to the blue squad" })
    .click();
  await expect(page.locator("#laboratory-total-0")).toHaveText(
    "2/8 units · 450 credits",
  );
  await page.screenshot({
    path: `output/playwright/laboratory-picker-${info.project.name}.png`,
  });

  await page.locator("#laboratory-fight").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#operation-mode")).toHaveText("COMBAT LABORATORY");
  const start = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(start.mode).toBe("laboratory");
  expect(start.laboratory!.setup.squads[0]).toEqual(["tank", "grenadier"]);
  await page.screenshot({
    path: `output/playwright/laboratory-fight-${info.project.name}.png`,
  });

  const headless = createLaboratory(start.laboratory!.setup);
  playLaboratory(headless);
  const first = await playToEnd(page);
  expect(hashState(first)).toBe(hashState(headless));

  const result = page.locator("#result-screen");
  await expect(result).toBeVisible();
  await expect(page.locator("#result-eyebrow")).toHaveText("COMBAT LABORATORY");
  await expect(page.locator("#result-description")).toContainText("#343");
  await expect(page.locator("#result-bests")).toBeHidden();
  await page.screenshot({
    path: `output/playwright/laboratory-result-${info.project.name}.png`,
  });

  await page.getByRole("button", { name: "Rerun" }).click();
  await expect(result).toBeHidden();
  const second = await playToEnd(page);
  expect(hashState(second)).toBe(hashState(first));

  // Nothing about the laboratory is stored as a match record or a save.
  const stored = await page.evaluate(() => Object.keys(localStorage));
  expect(stored.filter((key) => /record|saved/i.test(key))).toEqual([]);
  expect(errors).toEqual([]);
});
