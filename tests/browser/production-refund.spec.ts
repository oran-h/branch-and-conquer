import { expect, test } from "@playwright/test";

test("each production row shows its own refund and can cancel the active unit", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#produce-soldier").click();
  await page.locator("#production-group-toggle-support").click();
  await page.locator("#produce-harvester").click();

  const sentinel = page.getByRole("button", { name: /^Cancel Sentinel/ });
  const harvester = page.getByRole("button", { name: /^Cancel Harvester/ });
  await expect(harvester).toHaveAccessibleName(
    "Cancel Harvester · Refund 220 credits",
  );
  const pause = page.locator("#pause");
  await pause.click();
  await page.evaluate(() => window.__BAC__!.advance(35));
  const active = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.kind === "headquarters" && e.owner === 0)!
        .queue[0]!,
  );
  const refund = Math.floor((90 * active.remaining) / active.total);
  await expect(sentinel).toHaveAccessibleName(
    `Cancel Sentinel · Refund ${refund} credits`,
  );
  await expect(sentinel).toBeDisabled();
  await expect(harvester).toBeDisabled();
  await page.locator("#queue").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("production-cancel.png") });

  await pause.click();
  await sentinel.click();
  await expect(sentinel).toHaveCount(0);
  await expect(page.locator("#queue .queue-item strong")).toHaveText([
    "Harvester",
  ]);
  await expect(harvester).toBeEnabled();
  await expect(page.locator("#queue .queue-item small")).toHaveText(/^\d+s$/);
  await harvester.focus();
  await page.keyboard.press("Enter");
  await expect(harvester).toHaveCount(0);
  await expect(page.locator("#queue-count")).toHaveText("0 / 5");
});
