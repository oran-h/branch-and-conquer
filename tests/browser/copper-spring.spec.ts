import { expect, test } from "@playwright/test";
import { restartFromPause } from "./match-controls";

test("selects Copper Spring, restarts on it, and switches back to Verdant Divide", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const battlefield = page.getByRole("combobox", {
    name: "Battlefield",
    exact: true,
  });
  const start = page.getByRole("button", { name: /^Start skirmish/ });
  const pause = page.getByRole("button", { name: /^Pause/ });
  const canvas = page.locator("#game canvas");
  const map = () =>
    page.evaluate(() => {
      const { id, width, height } = window.__BAC__!.snapshot().state.map;
      return { id: id ?? "verdant-divide", width, height };
    });
  const copper = { id: "copper-spring", width: 40, height: 28 };

  await expect(battlefield).toHaveValue("verdant-divide");
  await battlefield.focus();
  await battlefield.press("c");
  await expect(battlefield).toHaveValue("copper-spring");
  await start.click();
  await expect.poll(map).toEqual(copper);
  await expect(page.locator("#map-name")).toHaveText("COPPER SPRING");
  await expect(page.locator("#map-details")).toHaveText("40 × 28 · FOG OF WAR");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(canvas).toBeVisible();

  await pause.click();
  await restartFromPause(page);
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect.poll(map).toEqual(copper);
  await expect(pause).toBeVisible();
  await pause.click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(battlefield).toHaveValue("copper-spring");

  await battlefield.selectOption({ label: "Verdant Divide" });
  await start.click();
  await expect
    .poll(map)
    .toEqual({ id: "verdant-divide", width: 72, height: 48 });
  await expect(page.locator("#map-name")).toHaveText("VERDANT DIVIDE");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});
