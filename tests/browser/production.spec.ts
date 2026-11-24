import { expect, test } from "@playwright/test";

test("the production bundle renders, selects and accepts native production", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/build-info.json", { timeout: 60000 });
  expect(response.ok()).toBe(true);
  const build = await response.json();
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BAC_EXPECTED_REVISION) {
    expect(process.env.BAC_EXPECTED_REVISION).toMatch(/^[a-f0-9]{40}$/);
    expect(build.revision).toBe(process.env.BAC_EXPECTED_REVISION);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#game canvas")).toBeVisible();
  expect(
    await page
      .locator("#game canvas")
      .evaluate(
        (canvas) => !!(canvas as HTMLCanvasElement).getContext("webgl"),
      ),
  ).toBe(true);
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  const productionTotal = () =>
    page.evaluate(() =>
      ["population", "queue-count"].reduce(
        (sum, id) =>
          sum + Number.parseInt(document.getElementById(id)!.textContent!, 10),
        0,
      ),
    );
  const before = await productionTotal();
  await page.locator("#produce-soldier").click();
  await expect.poll(productionTotal).toBe(before + 1);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#produce-soldier")).toBeDisabled();
  await expect(page.locator("#unavailable-soldier")).toHaveText(
    "Resume the match to produce units.",
  );
  expect(errors).toEqual([]);
});
