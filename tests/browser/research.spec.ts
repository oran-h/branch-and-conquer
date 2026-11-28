import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { exploreBattlefield } from "./fog";

const READY_TITLE =
  "Sentinels and Shielded Sentinels deal +3 damage per shot (13 → 16). Researches in 30 s alongside production. Bought once; no refund.";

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

/** Selects ids directly; used only for an enemy unit that is off screen. */
async function selectIds(page: Page, ids: number[]): Promise<void> {
  await page.evaluate(async (ids) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { selected: number[] };
    };
    view.selected = ids;
  }, ids);
}

async function start(page: Page, errors: string[]): Promise<void> {
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
}

test("researches Sentinel Weapons from headquarters alongside production and upgrades Sentinel damage", async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  await start(page, errors);
  const research = page.locator("#research-sentinel-weapons");
  const status = page.locator("#research-sentinel-weapons-status");
  const damage = page.locator("#selection-damage");
  const damageValue = page.locator("#damage-value");
  const initial = await state(page);
  const hqId = initial.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!.id;
  const soldierId = initial.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!.id;
  const enemySoldierId = initial.entities.find(
    (e) => e.owner === 1 && e.kind === "soldier",
  )!.id;

  // A Sentinel shows its base damage; the research action belongs to headquarters.
  await clickEntity(page, soldierId);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  await expect(damage).toBeVisible();
  await expect(damageValue).toHaveText("13 / shot before armor");
  await expect(research).toBeHidden();

  // Upgrades tab offers the upgrade with its price and explanation.
  await clickEntity(page, hqId);
  await expect(page.locator("#selection-title")).toHaveText(/Headquarters/);
  await expect(damageValue).toHaveText("No attack");
  await page.locator("#production-group-toggle-upgrades").click();
  await expect(research).toBeVisible();
  await expect(research).toBeEnabled();
  await expect(status).toHaveText("◆ 150");
  await expect(research).toHaveAttribute("title", READY_TITLE);

  const before = await state(page);
  expect(before.players[0].upgrades).toEqual({});
  await research.click();
  await expect(page.locator("#message")).toHaveText(
    "Sentinel Weapons research started.",
  );
  await expect(research).toBeDisabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  if ((await state(page)).players[0].upgrades["sentinel-weapons"] === undefined)
    await page.evaluate(() => window.__BAC__!.advance(1));
  const started = await state(page);
  const readyTick = started.players[0].upgrades["sentinel-weapons"]!;
  expect(Number.isSafeInteger(readyTick)).toBe(true);
  expect(readyTick - 600).toBeLessThan(started.tick);
  expect(readyTick - 600).toBeGreaterThanOrEqual(before.tick);
  expect(started.players[0].credits - started.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered - 150,
  );
  expect(started.commands.filter((c) => c.type === "research")).toEqual([]);
  await expect(status).toHaveText(
    `${Math.ceil((readyTick - started.tick) / 20)} s`,
  );
  await expect(research).toBeDisabled();
  await expect(research).toHaveAttribute(
    "title",
    "Research is already underway.",
  );
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/research-underway-${testInfo.project.name}.png`,
  });

  // Production stays available while research runs.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const beforeProduce = await state(page);
  await page.locator("#production-group-toggle-infantry").click();
  await page.locator("#produce-soldier").click();
  await page.locator("#production-group-toggle-upgrades").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // The click may land before the next tick; apply the pending command.
  if ((await state(page)).commands.some((c) => c.type === "produce"))
    await page.evaluate(() => window.__BAC__!.advance(1));
  const produced = await state(page);
  expect(produced.commands.filter((c) => c.type === "produce")).toEqual([]);
  const hqQueue = produced.entities.find((e) => e.id === hqId)!.queue;
  const pending = produced.commands.filter((c) => c.type === "produce");
  expect(hqQueue.length + pending.length).toBe(1);
  expect(produced.players[0].credits - produced.players[0].gathered).toBe(
    beforeProduce.players[0].credits - beforeProduce.players[0].gathered - 90,
  );
  expect(produced.players[0].upgrades).toEqual({
    "sentinel-weapons": readyTick,
  });

  // Deterministic countdown to the exact completion tick.
  const now = (await state(page)).tick;
  expect(readyTick - 1 - now).toBeGreaterThan(0);
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    readyTick - 1 - now,
  );
  expect((await state(page)).tick).toBe(readyTick - 1);
  await expect(status).toHaveText("1 s");
  await expect(research).toBeDisabled();
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect((await state(page)).tick).toBe(readyTick);
  await expect(status).toHaveText("Researched");
  await expect(page.locator("#message")).toHaveText(
    "Sentinel Weapons research complete.",
  );
  await expect(research).toBeDisabled();
  await expect(research).toHaveAttribute(
    "title",
    "Sentinel Weapons is already researched.",
  );
  const done = await state(page);
  expect(done.players[0].upgrades).toEqual({ "sentinel-weapons": readyTick });
  expect(done.players[1].upgrades).toEqual({});
  await page.screenshot({
    path: `output/playwright/research-complete-${testInfo.project.name}.png`,
  });

  // Existing and newly trained Sentinels now show the upgraded damage.
  const trainedId = done.entities
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id)
    .find((id) => !initial.entities.some((e) => e.id === id));
  expect(trainedId).toBeDefined();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  for (const id of [soldierId, trainedId!]) {
    await clickEntity(page, id);
    await expect(page.locator("#selection-title")).toHaveText("Sentinel");
    await expect(damage).toBeVisible();
    await expect(damageValue).toHaveText("16 / shot (+3) before armor");
    await expect(page.locator(".selection-panel")).not.toContainText(
      /base damage per shot|damage per hit|13 \/ shot/i,
    );
  }
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.screenshot({
    path: `output/playwright/research-damage-${testInfo.project.name}.png`,
  });

  // Stage an observed enemy so this checks damage visibility, independent of scouting.
  await exploreBattlefield(page);
  await selectIds(page, [enemySoldierId]);
  await expect(page.locator("#selection-title")).toContainText("Sentinel");
  await expect(damage).toBeHidden();
  await selectIds(page, [soldierId]);
  await expect(damageValue).toHaveText("16 / shot (+3) before armor");

  // Credits were spent once for research and once for the Sentinel.
  const final = await state(page);
  expect(final.players[0].credits - final.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered - 150 - 90,
  );
  expect(errors).toEqual([]);
});

test("explains that Sentinel Weapons is unaffordable and lists it in the Field manual", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("button", { name: "How to play" }).click();
  await expect(page.getByRole("dialog")).toContainText("Field manual");
  await expect(page.getByRole("dialog")).toContainText("Sentinel Weapons");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  // Stop the harvester so no delivery changes the balance during the check.
  const initial = await state(page);
  const harvesterId = initial.entities.find(
    (e) => e.owner === 0 && e.kind === "harvester",
  )!.id;
  const hqId = initial.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!.id;
  await clickEntity(page, harvesterId);
  await expect(page.locator("#selection-title")).toHaveText(/Harvester/);
  await page.keyboard.press("x");
  await expect
    .poll(
      async () =>
        (await state(page)).entities.find((e) => e.id === harvesterId)!.order
          .type,
    )
    .toBe("idle");
  const stopped = await state(page);
  expect(stopped.players[0].gathered).toBe(0);
  const credits = stopped.players[0].credits;
  expect(credits).toBe(360);

  await clickEntity(page, hqId);
  await page.locator("#production-group-toggle-upgrades").click();
  const research = page.locator("#research-sentinel-weapons");
  await expect(research).toBeEnabled();
  await page.locator("#production-group-toggle-infantry").click();
  for (let i = 0; i < 3; i++) await page.locator("#produce-soldier").click();
  await expect(page.locator("#credits")).toHaveText(String(credits - 270));
  await page.locator("#production-group-toggle-upgrades").click();
  await expect(research).toBeVisible();
  await expect(research).toBeDisabled();
  await expect(research).toHaveAttribute("title", "Not enough credits.");
  await expect(page.locator("#research-sentinel-weapons-status")).toHaveText(
    "◆ 150",
  );
  const after = await state(page);
  expect(after.players[0].gathered).toBe(0);
  expect(after.players[0].upgrades).toEqual({});
  expect(errors).toEqual([]);
});
