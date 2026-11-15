import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { startWithWebGL } from "./webgl";

test("the production build plays, explains unavailable actions, and exports issue diagnostics", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/build-info.json");
  expect(response.ok()).toBe(true);
  const build = await response.json();
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BAC_EXPECTED_REVISION) {
    expect(process.env.BAC_EXPECTED_REVISION).toMatch(/^[a-f0-9]{40}$/);
    expect(build.revision).toBe(process.env.BAC_EXPECTED_REVISION);
  }
  await page.goto("/");
  await startWithWebGL(page);
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  // The first selection shows its portrait without blocking the main thread
  // (#68): no task may approach the old multi-second canvas readback.
  await page.evaluate(() => {
    const w = window as unknown as { longest: number };
    w.longest = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        w.longest = Math.max(w.longest, entry.duration);
    }).observe({ type: "longtask" });
  });
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(
    await page.evaluate(
      () => (window as unknown as { longest: number }).longest,
    ),
  ).toBeLessThan(400);
  await page.locator("#produce-soldier").click();
  await page.locator("#produce-harvester").click();
  await expect(page.locator("#produce-soldier")).toBeDisabled();
  await expect(page.locator("#unavailable-soldier")).toHaveText(
    "Not enough credits.",
  );
  await expect(page.locator("#credits")).toHaveText("50");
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
  expect(report.state.players[0].credits).toBe(50);
  expect(
    report.recentCommands.filter(
      (command: { playerId: number }) => command.playerId === 0,
    ),
  ).toHaveLength(2);
  await page.getByRole("button", { name: "Close field manual" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Restart skirmish" }).click();
  await expect(page.locator("#credits")).toHaveText("360");
  expect(errors).toEqual([]);
});
