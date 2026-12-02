import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function state(page: Page) {
  return page.evaluate(() => window.__BAC__!.snapshot().state);
}

/** Native left click on an entity at its last drawn screen position. */
async function clickEntity(page: Page, id: number): Promise<void> {
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    id,
  );
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

/**
 * Moves the camera with one minimap click so that entity `id` is drawn below
 * the pause banner, where a paused screenshot shows it and its upgrade marks.
 */
async function clearOfBanner(page: Page, id: number): Promise<void> {
  const { map, entities } = await state(page);
  const unit = entities.find((e) => e.id === id)!;
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  // Centering 4.5 tiles above the unit draws it about 180 px below center.
  await minimap.click({
    position: {
      x: (unit.x / (map.width * 1000)) * box.width,
      y: ((unit.y - 4500) / (map.height * 1000)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    id,
  );
  expect(point!.y).toBeGreaterThan(page.viewportSize()!.height * 0.65);
}

/** Records the starting frequency of every tone the game creates. */
async function recordTones(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { tones: number[] };
    w.tones = [];
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = create.call(this);
      const param = oscillator.frequency;
      const set = param.setValueAtTime.bind(param);
      param.setValueAtTime = (value: number, time: number) => {
        w.tones.push(Math.round(value));
        return set(value, time);
      };
      return oscillator;
    };
  });
}

/** The two cash-register tones every purchase plays (see audio.spec.ts). */
const PURCHASE = [1568, 2093];
const purchaseTones = (page: Page) =>
  page.evaluate(
    (purchase) =>
      (window as unknown as { tones: number[] }).tones.filter((hz) =>
        purchase.includes(hz),
      ),
    PURCHASE,
  );

/** Fog is not under test here: give the player the credits for the test. */
async function giveCredits(page: Page, credits: number): Promise<void> {
  await page.evaluate(async (credits) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { players: { credits: number }[] } };
    };
    view.state.players[0]!.credits = credits;
  }, credits);
}

async function pause(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Pause/ }).click();
}

async function resume(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
}

/** The click may land before the next tick; apply any pending command. */
async function settle(page: Page): Promise<void> {
  if ((await state(page)).commands.length)
    await page.evaluate(() => window.__BAC__!.advance(1));
}

test("buys a damage upgrade for one Tank and one Artillery, which then deal more damage and look upgraded", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await recordTones(page);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await mkdir("output/playwright", { recursive: true });

  // Build two Tanks and an Artillery through the production buttons.
  await giveCredits(page, 6000);
  const hq = (await state(page)).entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  await clickEntity(page, hq.id);
  await expect(page.locator("#selection-title")).toHaveText(/Headquarters/);
  // Tanks and Artillery sit in a collapsed "Vehicles & Siege" category.
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-tank").click();
  await page.locator("#produce-artillery").click();
  await page.locator("#produce-tank").click();
  await pause(page);
  await settle(page);
  await page.evaluate(() => window.__BAC__!.advance(1100));
  const built = await state(page);
  const tanks = built.entities.filter(
    (e) => e.owner === 0 && e.kind === "tank",
  );
  const guns = built.entities.filter(
    (e) => e.owner === 0 && e.kind === "artillery",
  );
  expect(tanks).toHaveLength(2);
  expect(guns).toHaveLength(1);
  await resume(page);

  const tankButton = page.locator("#upgrade-tank-cannon");
  const gunButton = page.locator("#upgrade-siege-shells");
  const damageValue = page.locator("#damage-value");

  // Nothing upgradable is selected: no upgrade buttons.
  await clickEntity(page, hq.id);
  await expect(tankButton).toBeHidden();
  await expect(gunButton).toBeHidden();

  // A Tank offers only Tank Cannon, with its price and the base damage.
  const [first] = tanks;
  await clickEntity(page, first!.id);
  await expect(page.locator("#selection-title")).toHaveText("Tank");
  await expect(tankButton).toBeVisible();
  await expect(tankButton).toBeEnabled();
  await expect(page.locator("#upgrade-tank-cannon-label")).toHaveText(
    "Tank Cannon +15",
  );
  await expect(page.locator("#upgrade-tank-cannon-cost")).toHaveText("◆ 100");
  await expect(gunButton).toBeHidden();
  await expect(damageValue).toHaveText("60 / shot before armor");
  await clearOfBanner(page, first!.id);

  // A native click buys it with the purchase sound; the old damage remains.
  await page.evaluate(() => {
    (window as unknown as { tones: number[] }).tones = [];
  });
  await tankButton.click();
  await expect.poll(() => purchaseTones(page)).toEqual(PURCHASE);
  await expect(page.locator("#message")).toHaveText(
    "Tank Cannon ordered for 1 unit.",
  );
  await pause(page);
  await settle(page);
  const started = await state(page);
  const readyTick = started.entities.find(
    (e) => e.id === first!.id,
  )!.upgradeReadyTick!;
  await expect(tankButton).toBeDisabled();
  await expect(page.locator("#upgrade-tank-cannon-note")).toContainText(
    "Installing",
  );
  await expect(damageValue).toHaveText("60 / shot before armor");
  await page.evaluate(() => window.__BAC__!.advance(100));
  await page.screenshot({
    path: `output/playwright/unit-upgrade-installing-${testInfo.project.name}.png`,
  });

  // The panel changes on the exact tick: one tick early nothing, then +15.
  const now = (await state(page)).tick;
  await page.evaluate((n) => window.__BAC__!.advance(n), readyTick - 1 - now);
  expect((await state(page)).tick).toBe(readyTick - 1);
  await expect(damageValue).toHaveText("60 / shot before armor");
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect((await state(page)).tick).toBe(readyTick);
  await expect(damageValue).toHaveText("75 / shot (+15) before armor");
  await expect(page.locator("#upgrade-tank-cannon-note")).toHaveText(
    "Installed",
  );
  await expect(tankButton).toBeDisabled();
  await page.screenshot({
    path: `output/playwright/unit-upgrade-done-${testInfo.project.name}.png`,
  });

  await resume(page);

  // Artillery offers Siege Shells; keyboard activation buys it.
  await clickEntity(page, guns[0]!.id);
  await expect(page.locator("#selection-title")).toHaveText("Artillery");
  await expect(tankButton).toBeHidden();
  await expect(gunButton).toBeEnabled();
  await expect(page.locator("#upgrade-siege-shells-cost")).toHaveText("◆ 500");
  await expect(damageValue).toHaveText("100 / shot before armor");
  await gunButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#message")).toHaveText(
    "Siege Shells ordered for 1 unit.",
  );
  await pause(page);
  await settle(page);
  await page.evaluate(() => window.__BAC__!.advance(300));
  await expect(damageValue).toHaveText("125 / shot (+25) before armor");
  await expect(gunButton).toBeDisabled();
  expect(errors).toEqual([]);
});
