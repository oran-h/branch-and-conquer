import { expect, test } from "@playwright/test";

test("actual engine outcome and native result restart", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.advanced).toBeGreaterThan(0);
  expect(end.advanced).toBeLessThan(12000);
  expect(["blue", "red"]).toContain(end.outcome);
  await expect(page.locator("#result-screen")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("accelerated-match-result.png"),
  });
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  const fresh = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(fresh.outcome).toBe("playing");
  expect(fresh.tick).toBeLessThan(end.tick);
  expect(errors).toEqual([]);
});
