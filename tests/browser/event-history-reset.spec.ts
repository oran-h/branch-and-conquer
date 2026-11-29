import { expect, test } from "@playwright/test";
import { restartFromPause } from "./match-controls";

test("fresh match resets the Event history filter", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const history = page.locator("#event-history-details");
  const summary = history.locator("summary");
  const filter = page.locator("#event-history-filter");
  await summary.click();
  await filter.selectOption("combat");
  await summary.click();
  await summary.click();
  await expect(filter).toHaveValue("combat");

  await page.locator("#pause").click();
  await restartFromPause(page);
  await expect(page.locator("#paused-banner")).toBeHidden();
  if (!(await filter.isVisible())) await summary.click();
  await expect(filter).toHaveValue("all");
});
