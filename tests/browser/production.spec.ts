import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import {
  beginSelectionObservation,
  finishSelectionObservation,
} from "./selection-performance";
import { restartFromPause } from "./match-controls";

test("the production build plays, explains unavailable actions, and exports issue diagnostics", async ({
  page,
  request,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/build-info.json", { timeout: 60000 });
  expect(response.ok()).toBe(true);
  const build = await response.json();
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BAC_EXPECTED_REVISION) {
    expect(process.env.BAC_EXPECTED_REVISION).toMatch(/^[a-f0-9]{40}$/);
    expect(build.revision).toBe(process.env.BAC_EXPECTED_REVISION);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#game canvas")).toBeVisible();
  expect(
    await page
      .locator("#game canvas")
      .evaluate(
        (canvas) => !!(canvas as HTMLCanvasElement).getContext("webgl"),
      ),
  ).toBe(true);
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  // Measure a cold portrait selection after fonts and the initial scene paint settle.
  // Startup overlap is not attributed to the old portrait-readback regression.
  await beginSelectionObservation(page);
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const observation = await finishSelectionObservation(page);
  const timingPath = info.outputPath("first-selection-performance.json");
  await writeFile(timingPath, JSON.stringify(observation, null, 2));
  await info.attach("first-selection-performance", {
    path: timingPath,
    contentType: "application/json",
  });
  expect(observation.longest).toBeLessThan(800);
  await page.locator("#produce-shielded-sentinel").click();
  await page.locator("#produce-shielded-sentinel").click();
  await expect(page.locator("#produce-soldier")).toBeDisabled();
  await expect(page.locator("#unavailable-soldier")).toHaveText(
    "Not enough credits.",
  );
  await expect(page.locator("#credits")).toHaveText("60");
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(page.locator("#build-version")).toContainText(
    build.revision.slice(0, 7),
  );
  const link = new URL(
    (await page.locator("#report-bug").getAttribute("href")) as string,
  );
  expect(link.hostname).toBe("github.com");
  expect(link.searchParams.get("version")).toContain(build.revision);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download diagnostics" }).click();
  const download = await downloading;
  const report = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(report.build).toEqual(build);
  expect(report.state.players[0].credits).toBe(60);
  expect(
    report.recentCommands.filter(
      (command: { playerId: number }) => command.playerId === 0,
    ),
  ).toHaveLength(2);
  await page.getByRole("button", { name: "Close field manual" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expect(page.locator("#credits")).toHaveText("360");
  expect(errors).toEqual([]);
});
