import { expect, test, type Page } from "@playwright/test";
import {
  CRIPPLED_HEALTH_PERCENT,
  CRIPPLED_SPEED_PERCENT,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
} from "../../packages/content/src";

/**
 * #866: the Field manual's search finds the Thief and crippled-vehicle
 * entries by the words a player would type, with the current numbers.
 */

const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Find a control" });
const terms = (page: Page) => page.locator("#manual-controls dt:visible");
const descriptionOf = (page: Page, term: string) =>
  terms(page)
    .filter({ hasText: term })
    .locator("xpath=following-sibling::dd[1]");

async function openFromMenu(page: Page) {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.locator("#menu-help").click();
}

test("search finds the Thief entry with its steal rules", async ({ page }) => {
  await openFromMenu(page);
  await search(page).fill("steal");
  await expect
    .poll(async () =>
      (await terms(page).allTextContents()).map((t) => t.trim()),
    )
    .toContain("Thief → enemy Refinery");
  const thief = descriptionOf(page, "Thief → enemy Refinery");
  await expect(thief).toBeVisible();
  await search(page).fill("enemy refinery");
  await expect(thief).toContainText(
    `steals ${THIEF_STEAL_PERCENT}% of that player's credits (rounded down, at most ${THIEF_STEAL_CAP})`,
  );
  await expect(thief).toContainText("is used up");
});

test("search finds the crippled vehicles entry with its threshold and speed", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("crippled");
  await expect(
    terms(page).filter({ hasText: /^Crippled vehicles$/ }),
  ).toHaveCount(1);
  const crippled = descriptionOf(page, "Crippled vehicles");
  await expect(crippled).toBeVisible();
  await expect(crippled).toContainText(
    `below ${CRIPPLED_HEALTH_PERCENT}% of its maximum health`,
  );
  await expect(crippled).toContainText(
    `${CRIPPLED_SPEED_PERCENT}% of its speed`,
  );
});
