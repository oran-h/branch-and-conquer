import { expect, test } from "@playwright/test";

test("native production and actual match end/reset with accelerated engine ticks", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#production-group-toggle-support").click();
  await page.locator("#produce-harvester").click();
  await page.locator("#produce-soldier").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.advanced).toBeGreaterThan(0);
  expect(end.advanced).toBeLessThan(12000);
  expect(["blue", "red"]).toContain(end.outcome);
  await expect(page.locator("#result-screen")).toBeVisible();
  const state = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(state.players[0].produced).toBeGreaterThanOrEqual(2);
  await page.screenshot({
    path: info.outputPath("accelerated-match-result.png"),
  });
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  expect(
    await page.evaluate(
      () => window.__BAC__!.snapshot().state.players[0].produced,
    ),
  ).toBe(0);
  expect(errors).toEqual([]);
});
