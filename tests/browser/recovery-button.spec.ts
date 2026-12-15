import { expect, test, type Page } from "@playwright/test";
import { openGame } from "./keyboard-match";

/** The computed properties that make a pause-menu button look like one. */
const look = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      color: style.color,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      font: style.font,
      height: element.getBoundingClientRect().height,
    };
  });

// #807: the button is created in script and had no class, so it rendered as the
// browser's default: pale text on a near-white box.
test("Enable recovery looks like the other pause-menu buttons and still asks", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  // An earlier match's checkpoint. Starting another match asks first, and
  // keeping the old one leaves recovery off, which is what shows the button.
  await page.evaluate(() =>
    localStorage.setItem(
      "bac-recovery",
      JSON.stringify({ match: "earlier", save: "" }),
    ),
  );
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const dialog = page.locator("#replace-recovery-dialog");
  await dialog
    .getByRole("button", { name: "Keep previous checkpoint" })
    .click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const retry = page.getByRole("button", { name: "Enable recovery" });
  await expect(retry).toBeVisible();

  expect(await look(page, "#enable-recovery")).toEqual(
    await look(page, "#pause-save"),
  );
  await page.screenshot({ path: info.outputPath("enable-recovery.png") });

  // Arming Restart reveals more buttons. Restart must stay under the pointer,
  // so that the confirming click cannot land on a cinematic restart.
  const restart = page.locator("#restart-match");
  const unarmed = await restart.boundingBox();
  await restart.click();
  await expect(page.locator("#restart-nuke")).toBeVisible();
  expect(await restart.boundingBox()).toEqual(unarmed);
  await page.screenshot({ path: info.outputPath("enable-recovery-armed.png") });
  await page.keyboard.press("Escape");
  await expect(page.locator("#restart-nuke")).toBeHidden();

  // Keyboard: it follows the last button, shows focus and Enter asks.
  await page.locator("#pause-menu").focus();
  await page.keyboard.press("Tab");
  await expect(retry).toBeFocused();
  await expect(retry).not.toHaveCSS("outline-style", "none");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Keep previous checkpoint" })
    .click();
  await expect(dialog).toBeHidden();

  await retry.click();
  await expect(dialog).toBeVisible();
  expect(errors).toEqual([]);
});
