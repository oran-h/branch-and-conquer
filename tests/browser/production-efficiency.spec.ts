import { expect, test } from "@playwright/test";

test("researches headquarters efficiency and applies it to both grouped orders", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const selectHeadquarters = async () => {
    const position = await page.evaluate(() => {
      const bac = window.__BAC__!;
      const hq = bac
        .snapshot()
        .state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "headquarters",
        )!;
      return bac.screenPoint(hq.id)!;
    });
    await page.mouse.click(position.x, position.y);
    await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  };
  await selectHeadquarters();
  const upgrade = page.locator("#research-production-efficiency");
  const status = page.locator("#research-production-efficiency-status");
  const soldier = page.locator("#produce-soldier");
  const pause = page.getByRole("button", { name: /^Pause/ });
  const resume = page.getByRole("button", { name: /^Resume/ });
  const spending = () =>
    page.evaluate(() => {
      const player = window.__BAC__!.snapshot().state.players[0];
      return player.gathered - player.credits;
    });
  await expect(upgrade).toBeEnabled();
  await expect(status).toHaveText("◆ 300");
  await expect(soldier.locator(".unit-time")).toHaveText("5 sec");
  const spent = await spending();
  await page.locator("#production-group-toggle-upgrades").click();
  await upgrade.click();
  await expect.poll(spending).toBe(spent + 300);
  await pause.click();
  await expect(upgrade).toBeDisabled();
  const ready = await page.evaluate(
    () =>
      window.__BAC__!.snapshot().state.players[0].upgrades[
        "production-efficiency"
      ]!,
  );
  await page.evaluate((ready) => {
    const bac = window.__BAC__!;
    bac.advance(ready - bac.snapshot().state.tick - 1);
  }, ready);
  await expect(status).toHaveText("1 s");
  await expect(soldier.locator(".unit-time")).toHaveText("5 sec");
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(status).toHaveText("Researched");
  await expect(page.locator("#message")).toHaveText(
    "Production Efficiency research complete.",
  );
  await expect(soldier.locator(".unit-time")).toHaveText("4 sec");
  await page.evaluate(() => window.__BAC__!.advance(3));
  await expect(page.locator("#message")).toHaveText(
    "Production Efficiency research complete.",
  );
  await expect(upgrade).toHaveAttribute(
    "title",
    "Production Efficiency is already researched.",
  );
  await upgrade.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("efficiency-researched.png") });

  await resume.click();
  await page.locator("#production-group-toggle-infantry").click();
  await soldier.click();
  await soldier.click();
  await pause.click();
  const queue = await page.evaluate(() => {
    const state = window.__BAC__!.snapshot().state;
    return state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    )!.queue;
  });
  expect(queue).toHaveLength(2);
  expect(queue[0]).toMatchObject({ total: 80, started: true });
  expect(queue[1]).toMatchObject({
    total: 100,
    remaining: 100,
    started: false,
  });
  const rows = page.locator("#queue .queue-item");
  await expect(rows.locator("strong")).toHaveText("Sentinel X2");
  await expect(rows.locator("small")).toHaveText(
    `${Math.ceil(queue[0]!.remaining / 20)}s`,
  );
  await expect(rows.locator("button")).toHaveAttribute(
    "aria-label",
    "Cancel newest Sentinel · Refund 90 credits",
  );
  await rows.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("efficiency-queue.png") });
  await page.evaluate(
    (remaining) => window.__BAC__!.advance(remaining + 1),
    queue[0]!.remaining,
  );
  await expect(rows.locator("strong")).toHaveText("Sentinel");
  const next = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "headquarters",
        )!.queue[0]!,
  );
  expect(next).toMatchObject({ id: queue[1]!.id, total: 80, started: true });
  await page.evaluate(() => window.__BAC__!.advance(200));
  await expect(rows).toHaveCount(0);
  const final = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(final.players[0].produced).toBe(2);
  expect(final.players[0].upgrades["sentinel-weapons"]).toBeUndefined();

  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await page.locator("#leave-match-confirm").click();
  await page.locator("#start").click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await selectHeadquarters();
  await expect(status).toHaveText("◆ 300");
  await expect(soldier.locator(".unit-time")).toHaveText("5 sec");
  expect(errors).toEqual([]);
});
