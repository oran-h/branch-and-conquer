import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { exploreBattlefield } from "./fog";

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  health: number;
  order: { type: string; targetId?: number };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);

async function drawn(page: Page) {
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** Moves the camera over a world point with the minimap, as a player would. */
async function look(page: Page, point: { x: number; y: number }) {
  const map = (await state(page)).map,
    minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (point.x / (map.width * 1000)) * box.width,
      y: (point.y / (map.height * 1000)) * box.height,
    },
  });
  await drawn(page);
}

test("produces a Grenadier, orders a native attack, lands damage on the throw tick and keeps the target on screen for the capture", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // The production button shows its cost and build time and is affordable
  // with the starting 360 credits.
  const button = page.locator("#produce-grenadier");
  await expect(button).toContainText("Grenadier");
  await expect(button).toContainText("6 sec");
  await expect(button).toContainText("◆ 150");
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.locator("#queue")).toContainText("Grenadier");

  // Pause, then step through the build time in exact ticks.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = new Set((await entities(page)).map((e) => e.id));
  await advance(page, 140);
  const grenadier = (await entities(page)).find(
    (e) => !before.has(e.id) && e.owner === 0,
  )!;
  expect(grenadier.kind).toBe("grenadier");

  // Select it, bring a red Sentinel into view and right-click it. The red
  // base starts unexplored; this case tests the Grenadier, not scouting
  // (see fog.ts).
  await page.getByRole("button", { name: /^Resume/ }).click();
  await exploreBattlefield(page);
  await look(page, grenadier);
  const at = await screen(page, grenadier.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Grenadier");
  const target = (await entities(page)).find(
    (e) => e.owner === 1 && e.kind === "soldier",
  )!;
  await look(page, target);
  const aim = await screen(page, target.id);
  await page.mouse.click(aim.x, aim.y, { button: "right" });
  await expect
    .poll(
      async () =>
        (await entities(page)).find((e) => e.id === grenadier.id)!.order,
    )
    .toEqual({ type: "attack", targetId: target.id });

  // Pause and step one tick at a time until the first grenade is thrown.
  await page.getByRole("button", { name: /^Pause/ }).click();
  let throwTick = -1;
  let health = new Map<number, number>();
  for (let tick = 0; tick < 1200 && throwTick < 0; tick++) {
    health = new Map((await entities(page)).map((e) => [e.id, e.health]));
    await advance(page, 1);
    const now = await state(page);
    const shot = now.events.find(
      (e) => e.type === "shot" && e.entityId === grenadier.id,
    );
    if (shot) throwTick = shot.tick;
  }
  expect(throwTick).toBeGreaterThanOrEqual(0);

  // Damage resolved on the throw: the target and no blue unit lost health to
  // it. (Other red fire may hit blue units on the same tick, so only the
  // grenadier's target and red units are compared.)
  const after = await entities(page);
  const hurt = after.filter(
    (e) => e.owner === 1 && e.health < (health.get(e.id) ?? e.health),
  );
  expect(hurt.map((e) => e.id)).toContain(target.id);

  // The burst is drawn on the same tick, while the game stays paused. Aim the
  // camera below and to the left of the target, so the blast is clear of the
  // centred pause panel (the red base is in the battlefield's top-right
  // corner, where the camera cannot move further up or right).
  // The red Sentinel walked toward the Grenadier, so use where it stands now.
  const struck = after.find((e) => e.id === target.id) ?? target;
  await look(page, { x: struck.x - 3000, y: struck.y + 2500 });
  const blast = await screen(page, target.id);
  const game = (await page.locator("#game").boundingBox())!;
  expect(blast.x).toBeGreaterThan(game.x);
  expect(blast.x).toBeLessThan(game.x + game.width);
  expect(blast.y).toBeGreaterThan(game.y);
  expect(blast.y).toBeLessThan(game.y + game.height);
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/grenadier-blast-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
