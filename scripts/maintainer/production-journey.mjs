import { expect as assertions } from "@playwright/test";

// The standalone hosted driver must retain the runner's existing assertion ceiling.
const expect = assertions.configure({ timeout: 10000 });

// The local built-bundle gate and hosted verifier use the same player controls.
export async function productionJourney(
  page,
  { capture, onCaptureError } = {},
) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const canvas = page.locator("#game canvas");
  await expect(canvas).toBeVisible();
  expect(
    await canvas.evaluate((element) => !!element.getContext("webgl")),
  ).toBe(true);
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  if (capture) {
    try {
      await page.waitForFunction(
        () => {
          const clock = document.querySelector("#match-time")?.textContent;
          return /^\d{2}:\d{2}$/.test(clock ?? "") && clock >= "00:01";
        },
        undefined,
        { timeout: 60000 },
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: capture, type: "jpeg", quality: 78 });
    } catch (error) {
      if (!onCaptureError) throw error;
      onCaptureError(error);
    }
  }
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("Missing playable canvas");
  await page.mouse.click(
    bounds.x + bounds.width * 0.45,
    bounds.y + bounds.height * 0.55,
    { button: "right" },
  );
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  const productionTotal = () =>
    page.evaluate(() =>
      ["population", "queue-count"].reduce(
        (sum, id) =>
          sum + Number.parseInt(document.getElementById(id).textContent, 10),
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
}
