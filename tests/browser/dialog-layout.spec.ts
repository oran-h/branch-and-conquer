import { expect, test, type Locator } from "@playwright/test";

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
  { button: "How to play", id: "help-dialog", close: "Close field manual" },
  { button: "Almanac", id: "almanac-dialog", close: "Close almanac" },
]) {
  test(`${entry.button} keeps its close action visible after scrolling`, async ({
    page,
  }, info) => {
    await page.goto("/");
    await page
      .getByRole("navigation", { name: "Main menu" })
      .getByRole("button", { name: entry.button, exact: true })
      .click();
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
