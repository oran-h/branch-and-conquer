import { expect, test, type Locator } from "@playwright/test";

async function expectResearchRow(button: Locator): Promise<void> {
  const layout = await button.evaluate((element) => {
    const tile = element.getBoundingClientRect();
    const label = element.querySelector("strong")!.getBoundingClientRect();
    const status = element.querySelector(".unit-cost")!.getBoundingClientRect();
    const time = element.querySelector(".unit-time")!.getBoundingClientRect();
    return {
      card: element.classList.contains("production-button"),
      inGrid: element.parentElement!.classList.contains(
        "production-group-grid",
      ),
      labelBottom: label.bottom,
      statusTop: status.top,
      statusLeft: status.left,
      statusRight: status.right,
      timeLeft: time.left,
      tileLeft: tile.left,
      tileRight: tile.right,
    };
  });
  expect(layout.card).toBe(true);
  expect(layout.inGrid).toBe(true);
  expect(layout.labelBottom).toBeLessThanOrEqual(layout.statusTop + 1);
  expect(layout.statusLeft).toBeGreaterThanOrEqual(layout.tileLeft);
  expect(layout.statusRight).toBeLessThanOrEqual(layout.timeLeft - 2);
  expect(layout.statusRight).toBeLessThanOrEqual(layout.tileRight);
}

test("native damaged headquarters Fortification and restart", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .reverse()
      .find((n) => new URL(n).pathname.endsWith("/src/game/session.ts"))!;
    const { view } = await import(/* @vite-ignore */ url);
    view.state.entities.find(
      (e: { kind: string; owner: number }) =>
        e.kind === "headquarters" && e.owner === 0,
    ).health = 1000;
  });
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.locator("#home").click();
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-upgrades").click();
  const button = page.locator("#research-fortification");
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await expectResearchRow(button);
  await button.click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expectResearchRow(button);
  const ready = await page.evaluate(
    () => window.__BAC__!.snapshot().state.players[0].upgrades.fortification!,
  );
  expect(ready).toBeDefined();
  const tick = await page.evaluate(() => window.__BAC__!.snapshot().state.tick);
  await page.evaluate(
    (n) => window.__BAC__!.advance(n),
    Math.max(1, ready - tick + 1),
  );
  const hq = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.find((e) => e.kind === "headquarters" && e.owner === 0)!,
  );
  expect(hq.health).toBe(1600);
  expect(hq.maxHealth).toBe(3000);
  await expect(page.locator("#research-fortification-status")).toHaveText(
    "Researched",
  );
  await expect(page.locator("#health-value")).toHaveText("1600 / 3000");
  await expect(page.locator("#message")).toHaveText(
    "Fortification complete. Headquarters gained 600 maximum and current health once, preserving missing health.",
  );
  await expectResearchRow(button);
  await page.screenshot({ path: info.outputPath("fortified-hq.png") });
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  expect(
    await page.evaluate(
      () =>
        window
          .__BAC__!.snapshot()
          .state.entities.find(
            (e) => e.kind === "headquarters" && e.owner === 0,
          )!.maxHealth,
    ),
  ).toBe(2400);
});
