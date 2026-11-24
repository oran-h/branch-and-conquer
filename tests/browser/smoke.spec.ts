import { expect, test } from "@playwright/test";

test("native canvas selection and movement reach the running engine", async ({
  page,
}, info) => {
  test.setTimeout(200000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const unit = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(unit.x, unit.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([3]);
  await page.mouse.click(unit.x + 100, unit.y - 30, { button: "right" });
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === 3)!
            .order.type,
      ),
    )
    .toBe("move");
  await page.screenshot({ path: info.outputPath("native-smoke.png") });
  expect(errors).toEqual([]);
});
