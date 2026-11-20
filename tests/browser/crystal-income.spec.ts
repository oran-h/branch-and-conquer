import { expect, test } from "@playwright/test";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";

test("the top bar shows delivered income separately from the credit balance", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const income = page.locator("#crystal-income");
  const credits = page.locator("#credits");
  await expect(income).toHaveText("+0/min");
  await page.locator("#produce-soldier").click();
  await expect(credits).toHaveText("270");
  await page.getByRole("button", { name: /^Cancel Sentinel/ }).click();
  await expect
    .poll(async () => Number(await credits.textContent()))
    .toBeGreaterThan(270);
  await expect(income).toHaveText("+0/min");

  const pause = page.locator("#pause");
  await pause.click();
  const delivered = await page.evaluate((target) => {
    const match = window.__BAC__!;
    match.advance(target - match.snapshot().state.tick);
    const gathered = match.snapshot().state.players[0].gathered;
    return { gathered, label: `+${gathered.toLocaleString()}/min` };
  }, 45 * TICKS_PER_SECOND);
  expect(delivered.gathered).toBeGreaterThan(0);
  await expect(income).toHaveText(delivered.label);
  await expect(income).toBeInViewport();
  await expect(page.locator("#match-time")).toHaveText("00:45");
  await page.screenshot({ path: info.outputPath("crystal-income.png") });
  await expect(page.locator("#match-time")).toHaveText("00:45");

  await page.locator("#restart-match").click();
  await page.getByRole("button", { name: "Confirm restart" }).press("Enter");
  await expect(income).toHaveText("+0/min");
  await expect(credits).toHaveText("360");
});
