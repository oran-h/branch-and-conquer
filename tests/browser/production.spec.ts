import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { restartFromPause } from "./match-controls";

test("the production build plays, explains unavailable actions, and exports issue diagnostics", async ({
  page,
  request,
}) => {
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
  // Functional rendering stays in smoke; cold-selection timing is an explicit diagnostic.
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  const productionTotal = () =>
    page.evaluate(() =>
      ["population", "queue-count"].reduce(
        (sum, id) =>
          sum + Number.parseInt(document.getElementById(id)!.textContent!, 10),
        0,
      ),
    );
  const beforeProduction = await productionTotal();
  await page.locator("#produce-shielded-sentinel").click();
  await page.locator("#produce-shielded-sentinel").click();
  // Queued plus completed units is stable even when a job finishes during input.
  await expect.poll(productionTotal).toBe(beforeProduction + 2);
  // Freeze the live economy before observing feedback and exporting its exact state.
  // Harvesters may legitimately deliver credits before or between these native clicks.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#produce-soldier")).toBeDisabled();
  await expect(page.locator("#unavailable-soldier")).toHaveText(
    "Resume the match to produce units.",
  );
  await expect(page.locator("#production-detail")).toContainText(
    "Resume the match to produce units.",
  );
  const credits = Number(
    (await page.locator("#credits").textContent())!.replaceAll(",", ""),
  );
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
  const player = report.state.players[0];
  expect(player.credits).toBe(credits);
  expect(Number.isSafeInteger(player.gathered)).toBe(true);
  expect(player.gathered).toBeGreaterThanOrEqual(0);
  expect(player.credits).toBe(360 + player.gathered - 2 * 150);
  expect(
    report.recentCommands.filter(
      (command: { playerId: number }) => command.playerId === 0,
    ),
  ).toHaveLength(2);
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await restartFromPause(page);
  await expect(page.locator("#selection-count")).toHaveText("00");
  await expect(page.locator("#queue-count")).toHaveText("0 / 5");
  expect(errors).toEqual([]);
});
