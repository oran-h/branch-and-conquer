import { expect, test } from "@playwright/test";
import { clickMatchControl } from "./match-controls";

test("completes a skirmish through the real interface", async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.RUN_FULL_MATCH !== "1",
    "Opt-in real-time match validation",
  );
  test.setTimeout(24 * 60 * 1000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#production-group-toggle-support").click();
  await page.locator("#produce-harvester").click();
  const result = page.locator("#result-screen");
  for (let turn = 0; turn < 32; turn++) {
    if (await result.isVisible()) break;
    for (let i = 0; i < 5; i++) {
      if (!(await clickMatchControl(page.locator("#produce-soldier"), result)))
        break;
      await page.waitForTimeout(100);
    }
    if (await result.isVisible()) break;
    const selected = await clickMatchControl(
      page.locator("#select-army"),
      result,
    );
    if (await result.isVisible()) break;
    if (selected) {
      // Bring the enemy headquarters into view with the minimap, as a player would.
      const enemy = await page.evaluate(() => {
        const state = window.__BAC__!.snapshot().state;
        const hq = state.entities.find((e) => e.id === 6);
        return hq
          ? {
              x: hq.x / (state.map.width * 1000),
              y: hq.y / (state.map.height * 1000),
            }
          : null;
      });
      if (enemy) {
        const minimap = page.locator("#minimap");
        const box = (await minimap.boundingBox())!;
        // Bounded like the other optional controls: the result screen can
        // cover the minimap if the match ends between observation and click.
        await clickMatchControl(
          {
            isEnabled: () => minimap.isVisible(),
            click: (options) =>
              minimap.click({
                ...options,
                position: { x: enemy.x * box.width, y: enemy.y * box.height },
              }),
          },
          result,
        );
        await page.waitForTimeout(100);
      }
      if (await result.isVisible()) break;
      const target = await page.evaluate(() => window.__BAC__!.screenPoint(6));
      if (target)
        await page.mouse.click(target.x, target.y, { button: "right" });
    }
    await page.waitForTimeout(20000);
  }
  await expect(page.locator("#result-screen")).toBeVisible();
  console.log(
    "Full match result:",
    await page.evaluate(() => {
      const s = window.__BAC__!.snapshot().state;
      return { outcome: s.outcome, seconds: s.tick / 20, players: s.players };
    }),
  );
  await page.screenshot({
    path: testInfo.outputPath(`full-match-${testInfo.project.name}.png`),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  expect(
    await page.evaluate(
      () => window.__BAC__!.snapshot().state.players[0].produced,
    ),
  ).toBe(0);
  expect(errors).toEqual([]);
});
