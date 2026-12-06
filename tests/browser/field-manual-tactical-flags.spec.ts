import { expect, test, type Page } from "@playwright/test";
import { MAX_TACTICAL_MARKERS } from "../../apps/web/src/game/tactical-markers";

// #895: the Field manual's search finds the tactical flags entry by the
// words on the panel, and the panel counts flags out of the same limit.

const TERM = "Place marker → tactical flags";
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Find a control" });
const terms = (page: Page) => page.locator("#manual-controls dt:visible");
const visibleTerms = async (page: Page) =>
  (await terms(page).allTextContents()).map((t) => t.trim());

test("the Field manual explains tactical flags and the counter uses the limit (#895)", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.locator("#menu-help").click();

  for (const query of ["flag", "marker", "place marker"]) {
    await search(page).fill(query);
    await expect.poll(() => visibleTerms(page)).toContain(TERM);
  }
  const entry = terms(page)
    .filter({ hasText: TERM })
    .locator("xpath=following-sibling::dd[1]");
  await expect(entry).toContainText(
    `You can keep up to ${MAX_TACTICAL_MARKERS} flags at once.`,
  );
  await page.getByRole("button", { name: "Close field manual" }).click();

  // The panel counts out of the same limit, before and after a placement.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const count = page.locator("#tactical-marker-count");
  await expect(count).toHaveText(`0 / ${MAX_TACTICAL_MARKERS}`);
  await page.locator("#place-tactical-marker").click();
  const field = (await page.locator("#game canvas").boundingBox())!;
  await page.mouse.click(
    field.x + field.width * 0.6,
    field.y + field.height * 0.45,
  );
  await expect(count).toHaveText(`1 / ${MAX_TACTICAL_MARKERS}`);
  await expect(
    page.getByRole("button", { name: "Remove tactical marker 1" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
