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
  order: {
    type: string;
    targetId?: number;
    destination?: { x: number; y: number };
  };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const entity = async (page: Page, id: number) =>
  (await entities(page)).find((e) => e.id === id)!;
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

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

test("produces an RPG soldier, refuses infantry targets, splits a mixed selection and fires at a vehicle", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // The RPG soldier is infantry, so it is listed under Infantry, which starts
  // expanded (#556). The button shows its cost and build time.
  const button = page.locator(
    "#production-group-body-infantry #produce-rpg-soldier",
  );
  await expect(button).toContainText("RPG Soldier");
  await expect(button).toContainText("6 sec");
  await expect(button).toContainText("◆ 150");
  await button.click();
  await expect(page.locator("#queue")).toContainText("RPG Soldier");

  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = new Set((await entities(page)).map((e) => e.id));
  await advance(page, 140);
  const launcher = (await entities(page)).find(
    (e) => !before.has(e.id) && e.owner === 0,
  )!;
  expect(launcher.kind).toBe("rpg-soldier");
  const sentinel = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  const enemyInfantry = (await entities(page)).find(
    (e) => e.owner === 1 && e.kind === "soldier",
  )!;
  const enemyHarvester = (await entities(page)).find(
    (e) => e.owner === 1 && e.kind === "harvester",
  )!;
  await page.getByRole("button", { name: /^Resume/ }).click();
  // The red base starts unexplored; this case tests the RPG soldier's
  // targeting, not scouting (see fog.ts).
  await exploreBattlefield(page);

  // Alone, an attack order on enemy infantry is refused with the reason.
  await look(page, launcher);
  let at = await screen(page, launcher.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("RPG Soldier");
  await look(page, enemyInfantry);
  at = await screen(page, enemyInfantry.id);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect(page.locator("#message")).toHaveText(
    "RPG soldiers can only attack vehicles and buildings.",
  );
  expect((await entity(page, launcher.id)).order.type).not.toBe("attack");

  // Attack move (E) and a click on the same infantry is refused the same way:
  // the status line shows the reason, not the attack-move prompt, attack
  // mode ends, and the RPG soldier gets no order.
  const orderBefore = (await entity(page, launcher.id)).order;
  await page.keyboard.press("e");
  await expect(page.locator("#message")).toHaveText(
    "Attack move: click a destination on the battlefield.",
  );
  at = await screen(page, enemyInfantry.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#message")).toHaveText(
    "RPG soldiers can only attack vehicles and buildings.",
  );
  expect(
    await page.evaluate(async () => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      return view.attackMode;
    }),
  ).toBe(false);
  expect((await entity(page, launcher.id)).order).toEqual(orderBefore);

  // With a Sentinel added, the Sentinel attacks and the RPG walks along.
  await look(page, launcher);
  at = await screen(page, sentinel.id);
  await page.keyboard.down("Shift");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up("Shift");
  await expect
    .poll(() => selected(page))
    .toEqual(expect.arrayContaining([launcher.id, sentinel.id]));
  await look(page, enemyInfantry);
  const infantryNow = await entity(page, enemyInfantry.id);
  at = await screen(page, enemyInfantry.id);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(async () => (await entity(page, sentinel.id)).order)
    .toEqual({ type: "attack", targetId: enemyInfantry.id });
  const follower = (await entity(page, launcher.id)).order;
  expect(follower.type).toBe("attack-move");
  // The match keeps running, so the enemy may step between this reading and
  // the click: the attack-move goes to where it stood when clicked, within a
  // tile of the reading.
  expect(
    Math.hypot(
      follower.destination!.x - infantryNow.x,
      follower.destination!.y - infantryNow.y,
    ),
  ).toBeLessThanOrEqual(1000);

  // Alone again, it accepts an enemy Harvester and fires at it.
  await page.keyboard.press("Escape");
  await look(page, launcher);
  at = await screen(page, launcher.id);
  await page.mouse.click(at.x, at.y);
  await look(page, enemyHarvester);
  at = await screen(page, enemyHarvester.id);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(async () => (await entity(page, launcher.id)).order)
    .toEqual({ type: "attack", targetId: enemyHarvester.id });

  // Stop it, then (fixture, as in tank.spec.ts) place one red Tank 3900
  // units away on open ground: inside the RPG's reach (range plus the Tank's
  // body), outside the Tank's reach (range plus the RPG's body). Holding
  // position, the RPG fires at it by itself. Step one tick at a time.
  await page.keyboard.press("x");
  await expect
    .poll(async () => (await entity(page, launcher.id)).order.type)
    .toBe("idle");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const tankId = await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const s = view.state;
    const self = s.entities.find((e: { id: number }) => e.id === id);
    const open = (x: number, y: number) =>
      s.map.terrain[
        Math.floor(y / 1000) * s.map.width + Math.floor(x / 1000)
      ] === 0;
    for (const dx of [3900, -3900])
      for (const dy of [0, 1000, -1000]) {
        const x = self.x + dx,
          y = self.y + dy;
        if (Math.hypot(dx, dy) > 3900 + 300 || !open(x, y)) continue;
        const tank = {
          ...structuredClone(self),
          id: s.nextId++,
          owner: 1,
          kind: "tank",
          x,
          y,
          health: 450,
          maxHealth: 450,
          order: { type: "idle" },
          movement: { path: [], pathGoal: "", blockedTicks: 0 },
          weapon: { nextAttack: 0 },
        };
        s.entities.push(tank);
        return tank.id as number;
      }
    return null;
  }, launcher.id);
  expect(tankId).not.toBeNull();
  const shot = await page.evaluate((id) => {
    const game = window.__BAC__!;
    for (let tick = 0; tick < 200; tick++) {
      game.advance(1);
      const s = game.snapshot().state;
      const event = s.events.find(
        (e) => e.type === "shot" && e.entityId === id && e.tick === s.tick - 1,
      );
      if (event)
        return {
          to: event.to,
          kind:
            s.entities.find((e) => e.x === event.to.x && e.y === event.to.y)
              ?.kind ?? null,
        };
    }
    return null;
  }, launcher.id);
  expect(shot).not.toBeNull();
  expect(shot!.kind).toBe("tank");
  // The Tank, out of its own reach, has not damaged the RPG.
  expect((await entity(page, launcher.id)).health).toBe(launcher.health);
  await look(page, { x: shot!.to.x + 4000, y: shot!.to.y - 5000 });
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/rpg-rocket-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
