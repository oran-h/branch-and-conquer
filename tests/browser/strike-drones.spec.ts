import { expect, test, type Page } from "@playwright/test";
import {
  DRONE_CENTER_DAMAGE,
  DRONE_MAX_STOCK,
  DRONE_START_STOCK,
} from "../../packages/content/src/index";

// Strike drones (#159) through the real interface: the headquarters button
// with its stock, aiming with Esc and right-click cancel, a launch that
// spends the stock and blocks the button with a reason, and the explosion.

async function startWithHeadquarters(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-abilities").click();
}

/** A screen point a few tiles east of the blue Sentinels, on open ground. */
async function openGround(page: Page) {
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  return { x: soldier.x + 160, y: soldier.y };
}

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test("the headquarters offers a strike drone with its stock; Esc and right click cancel aiming", async ({
  page,
}) => {
  await startWithHeadquarters(page);
  const button = page.locator("#strike-drone");
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(page.locator("#drone-stock")).toHaveText(
    `${DRONE_START_STOCK} / ${DRONE_MAX_STOCK} ready`,
  );
  await expect(button).toHaveAttribute("aria-description", /Launch at a tile/);
  // The renewal is visible on the button: a countdown and a filling bar.
  await expect(page.locator("#drone-next")).toHaveText(
    /^Next drone in [01]:[0-5]\d · one a minute$/,
  );
  await page.keyboard.press("Space");
  const before = await page
    .locator("#drone-progress-fill")
    .evaluate((e) => parseFloat((e as HTMLElement).style.width));
  // Half a minute of play: the countdown drops and the bar fills.
  await page.evaluate(() => window.__BAC__!.advance(600));
  await expect(page.locator("#drone-next")).toHaveText(
    /^Next drone in 0:[0-5]\d · one a minute$/,
  );
  await expect
    .poll(() =>
      page
        .locator("#drone-progress-fill")
        .evaluate((e) => parseFloat((e as HTMLElement).style.width)),
    )
    .toBeGreaterThanOrEqual(before + 30);
  // Bring each renewal to the next tick rather than playing two more
  // minutes, in which the unattended base would fall.
  const renewNow = () =>
    page.evaluate(async () => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      view.state.players[0].nextDroneTick = view.state.tick + 1;
      window.__BAC__!.advance(2);
    });
  for (let stock = DRONE_START_STOCK + 1; stock <= DRONE_MAX_STOCK; stock++) {
    await renewNow();
    await expect(page.locator("#drone-stock")).toHaveText(
      `${stock} / ${DRONE_MAX_STOCK} ready`,
    );
  }
  await expect(page.locator("#drone-next")).toHaveText(
    "Stock full · one a minute",
  );
  await page.keyboard.press("Space");

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toContainText(
    "Click explored ground to target the strike drone",
  );
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText("Strike drone cancelled.");
  // Cancelling keeps the headquarters selected and spends nothing.
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  await button.click();
  const at = await openGround(page);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect((await snapshot(page)).players[0]!.drones).toBe(DRONE_MAX_STOCK);
});

test("a launch spends the stock, blocks the button with a reason, and explodes on the target", async ({
  page,
}) => {
  await startWithHeadquarters(page);
  const button = page.locator("#strike-drone");
  await button.click();
  const at = await openGround(page);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#message")).toHaveText("Strike drone launched.");
  await expect.poll(async () => (await snapshot(page)).drones.length).toBe(1);
  await expect(page.locator("#drone-stock")).toHaveText(
    `${DRONE_START_STOCK - 1} / ${DRONE_MAX_STOCK} ready`,
  );
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "aria-description",
    /^No strike drone ready\. Next drone in \d:\d\d · one a minute\.$/,
  );

  // Put an enemy Tank on the target tile, then let the drone arrive.
  const target = (await snapshot(page)).drones[0]!;
  await page.evaluate(
    async ({ tileX, tileY }) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const s = view.state;
      const template = s.entities.find(
        (e: { owner: number; kind: string }) =>
          e.owner === 1 && e.kind === "soldier",
      );
      s.entities.push({
        ...structuredClone(template),
        id: s.nextId++,
        kind: "tank",
        health: 450,
        maxHealth: 450,
        x: tileX * 1000 + 500,
        y: tileY * 1000 + 500,
        order: { type: "idle" },
        movement: { path: [], pathGoal: "", blockedTicks: 0 },
      });
    },
    { tileX: target.tileX, tileY: target.tileY },
  );
  await expect
    .poll(
      async () =>
        (await snapshot(page)).events.some(
          (e) => e.type === "strike-drone-impact",
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
  const tank = (await snapshot(page)).entities.find(
    (e) => e.kind === "tank" && e.owner === 1,
  )!;
  expect(tank.maxHealth - tank.health).toBeGreaterThanOrEqual(
    DRONE_CENTER_DAMAGE,
  );
  expect((await snapshot(page)).drones).toEqual([]);
});
