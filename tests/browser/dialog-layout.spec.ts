import { expect, test, type Locator } from "@playwright/test";
import { clickMenuUtility } from "./menu-helpers";

async function fitsHorizontally(dialog: Locator) {
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
}

test("settings fit without scrolling and retain keyboard and audio controls", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.locator("#settings-dialog");
  await fitsHorizontally(dialog);
  expect(
    await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  ).toBe(true);
  await expect(dialog.getByRole("button", { name: /Done/ })).toBeInViewport();
  for (const id of [
    "setting-volume",
    "setting-music-volume",
    "setting-combat-volume",
    "setting-interface-volume",
  ]) {
    await expect(page.locator(`#${id}`)).toBeInViewport();
  }
  await page.locator("#setting-music-volume").focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#setting-music-volume")).toHaveValue("5");
  await page.keyboard.press("Tab");
  await expect(page.locator("#setting-combat-volume")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#setting-music-volume")).toBeFocused();
  await page.locator("#setting-edge-scroll").uncheck();
  await page.screenshot({ path: info.outputPath("settings.png") });
  await dialog.getByRole("button", { name: /Done/ }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.locator("#setting-edge-scroll")).not.toBeChecked();
  await expect(page.locator("#setting-music-volume")).toHaveValue("5");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("bac-settings")!).musicVolume,
    ),
  ).toBe(5);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});

for (const entry of [
  {
    button: "How to play",
    menu: "help" as const,
    itemId: "menu-help",
    id: "help-dialog",
    close: "Close field manual",
  },
  {
    button: "Almanac",
    menu: "tools" as const,
    itemId: "menu-almanac",
    id: "almanac-dialog",
    close: "Close almanac",
  },
]) {
  test(`${entry.button} keeps its close action visible after scrolling`, async ({
    page,
  }, info) => {
    await page.goto("/");
    await clickMenuUtility(page, entry.menu, entry.itemId);
    const dialog = page.locator(`#${entry.id}`);
    await expect(dialog).toBeVisible();
    await fitsHorizontally(dialog);
    await page.screenshot({ path: info.outputPath(`${entry.id}.png`) });
    await dialog.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect(
      dialog.getByRole("button", { name: entry.close }),
    ).toBeInViewport();
    await dialog.getByRole("button", { name: entry.close }).click();
    await expect(dialog).not.toBeVisible();
  });
}

test("the pause menu resumes the match and restores focus after its dialogs (#699)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  const topbarPause = page.locator("#pause");
  const menu = page.getByRole("region", { name: "Match paused" });
  const resume = menu.getByRole("button", { name: /Resume match$/ });
  await topbarPause.click();
  await expect(menu).toBeVisible();
  const pausedTick = await page.evaluate(
    () => window.__BAC__!.snapshot().state.tick,
  );
  await resume.click();
  await expect(menu).toBeHidden();
  await page.waitForFunction(
    (tick) => window.__BAC__!.snapshot().state.tick > tick,
    pausedTick,
  );

  await page.keyboard.press("Space");
  await expect(menu).toBeVisible();
  await resume.focus();
  await page.keyboard.press("Tab");
  const settings = menu.getByRole("button", { name: "Settings" });
  await expect(settings).toBeFocused();
  await expect(settings).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  const settingsDialog = page.getByRole("dialog", { name: "Settings" });
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toBeHidden();
  await expect(settings).toBeFocused();
  await expect(menu).toBeVisible();

  const almanac = menu.getByRole("button", { name: "Almanac" });
  await almanac.click();
  const almanacDialog = page.locator("#almanac-dialog");
  await expect(almanacDialog).toBeVisible();
  await almanacDialog.getByRole("button", { name: "Close almanac" }).click();
  await expect(almanacDialog).toBeHidden();
  await expect(almanac).toBeFocused();
  await expect(menu).toBeVisible();

  await resume.focus();
  await page.keyboard.press("Space");
  await expect(menu).toBeHidden();
  await expect(topbarPause).toHaveText(/^Pause/);
});
