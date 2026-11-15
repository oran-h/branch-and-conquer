import { expect, type Page } from "@playwright/test";

export async function startWithWebGL(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#game canvas")).toBeVisible();
  expect(
    await page
      .locator("#game canvas")
      .evaluate(
        (canvas) => !!(canvas as HTMLCanvasElement).getContext("webgl"),
      ),
  ).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);
}
