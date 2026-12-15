import { expect, type Page } from "@playwright/test";

/** Selects a battlefield via the dedicated Map Selection modal on the Start Screen. */
export async function selectBattlefield(page: Page, id: string): Promise<void> {
  await page.locator("#change-map").click();
  await page
    .locator(`#map-select-dialog button[data-battlefield="${id}"]`)
    .click();
}

/** Opens the Advanced setup dialog from the Start Screen. */
export async function openAdvancedSetup(page: Page): Promise<void> {
  const dialog = page.locator("#advanced-setup-dialog");
  if (await dialog.isVisible()) return;
  const open = page.locator("#open-advanced-setup");
  await expect(open).toBeVisible();
  await open.click();
  await expect(dialog).toBeVisible();
}

/** Closes the Advanced setup dialog when it is open. */
export async function closeAdvancedSetup(page: Page): Promise<void> {
  const dialog = page.locator("#advanced-setup-dialog");
  if (!(await dialog.isVisible())) return;
  await page.locator("#advanced-setup-done").click();
  await expect(dialog).toBeHidden();
}

/** Opens a Main Menu header popover and clicks one of its items. */
export async function clickMenuUtility(
  page: Page,
  kind: "help" | "tools",
  itemId: string,
): Promise<void> {
  const toggleId = kind === "help" ? "menu-help-toggle" : "menu-tools-toggle";
  const panelId = kind === "help" ? "menu-help-menu" : "menu-tools-menu";
  const panel = page.locator(`#${panelId}`);
  if (!(await panel.isVisible())) {
    await page.locator(`#${toggleId}`).click();
    await expect(panel).toBeVisible();
  }
  await page.locator(`#${itemId}`).click();
}

/** Selects a Game Mode card on the Start Screen and clicks the unified Start CTA. */
export async function startMode(
  page: Page,
  mode: "skirmish" | "survival" | "naval",
): Promise<void> {
  await page.locator(`#mode-${mode}`).click();
  await page.locator("#start").click();
}

/** Opens the secondary More orders tray when it is currently closed (#939). */
export async function openMoreOrders(page: Page): Promise<void> {
  const panel = page.locator("#more-orders-panel");
  if (await panel.isVisible()) return;
  const toggle = page.locator("#more-orders-toggle");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(panel).toBeVisible();
}

/** Expands the post-match details disclosure on the result screen when collapsed. */
export async function openResultDetails(page: Page): Promise<void> {
  const details = page.locator("#result-details");
  await expect(details).toBeVisible();
  if ((await details.getAttribute("open")) === null) {
    await details.locator("> summary").click();
  }
}
