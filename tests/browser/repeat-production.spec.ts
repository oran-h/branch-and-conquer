import { expect, test } from "@playwright/test";

test("repeat is a native toggle and shows when production runs out of credits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const repeat = page.getByRole("button", {
    name: "Repeat Sentinel",
    exact: true,
  });
  const status = page.locator("#repeat-status");
  await repeat.click();
  await expect(repeat).toHaveAttribute("aria-pressed", "true");
  await expect(status).toHaveText("Repeating Sentinel");

  await page.locator("#pause").click();
  const produced = await page.evaluate(() => {
    window.__BAC__!.advance(200);
    return window.__BAC__!.snapshot().state.players[0].produced;
  });
  expect(produced).toBeGreaterThanOrEqual(2);
  await expect(repeat).toBeDisabled();

  await page.locator("#pause").click();
  const repeatArtillery = page.getByRole("button", {
    name: "Repeat Artillery",
    exact: true,
  });
  await expect(repeatArtillery).toBeEnabled();
  await repeatArtillery.focus();
  await expect(repeatArtillery).toBeFocused();
  await repeatArtillery.press("Space");
  await expect(repeat).toHaveAttribute("aria-pressed", "false");
  await expect(repeatArtillery).toHaveAttribute("aria-pressed", "true");
  // Allow any Sentinel already in training to finish after switching kinds.
  await page.locator("#pause").click();
  await page.evaluate(() => window.__BAC__!.advance(100));
  await expect(status).toHaveText("Repeating Artillery: waiting for credits");
  await page.locator("#pause").click();
  await page.getByRole("button", { name: "Stop repeat production" }).click();
  await expect(repeatArtillery).toHaveAttribute("aria-pressed", "false");
  await expect(status).toBeHidden();
});
