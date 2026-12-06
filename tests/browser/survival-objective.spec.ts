import { expect, test, type Page } from "@playwright/test";
import { openGame } from "./keyboard-match";
import { restartFromPause } from "./match-controls";
import { startMode } from "./menu-helpers";

const expectSurvivalObjective = async (page: Page) => {
  await expect(page.locator("#objective-title")).toHaveText("Hold the line.");
  await expect(page.locator("#objective-detail")).toHaveText(
    "Survive 3 waves · Protect your HQ.",
  );
};

test("Survival objective describes its real win condition after start and restart (#774)", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors = await openGame(page);

  await startMode(page, "survival");
  await expectSurvivalObjective(page);
  await page.locator(".objective").screenshot({
    path: info.outputPath("survival-objective.png"),
  });

  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expectSurvivalObjective(page);

  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await page.locator("#leave-match-confirm").click();
  await startMode(page, "skirmish");
  await expect(page.locator("#objective-title")).toHaveText(
    "Break their command.",
  );
  await expect(page.locator("#objective-detail")).toHaveText(
    "Destroy red HQ · Protect harvesters.",
  );
  expect(errors).toEqual([]);
});
