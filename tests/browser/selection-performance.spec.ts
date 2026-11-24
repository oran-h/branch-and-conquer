import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import {
  beginSelectionObservation,
  finishSelectionObservation,
} from "./selection-performance";

// Explicit production diagnostic; ordinary functional smoke has no machine-speed assertion.
test("cold production selection stays below the 800 ms longest-task ceiling", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#game canvas")).toBeVisible();
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  await beginSelectionObservation(page);
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const observation = await finishSelectionObservation(page);
  const path = info.outputPath("first-selection-performance.json");
  await writeFile(path, JSON.stringify(observation, null, 2));
  await info.attach("first-selection-performance", {
    path,
    contentType: "application/json",
  });
  expect(observation.longest).toBeLessThan(800);
});
