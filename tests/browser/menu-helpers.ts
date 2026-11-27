import type { Page } from "@playwright/test";

/** Selects a battlefield via the dedicated Map Selection modal on the Start Screen. */
export async function selectBattlefield(page: Page, id: string): Promise<void> {
  await page.locator("#change-map").click();
  await page
    .locator(`#map-select-dialog button[data-battlefield="${id}"]`)
    .click();
}

/** Selects a Game Mode card on the Start Screen and clicks the unified Start CTA. */
export async function startMode(
  page: Page,
  mode: "skirmish" | "survival" | "naval",
): Promise<void> {
  await page.locator(`#mode-${mode}`).click();
  await page.locator("#start").click();
}
