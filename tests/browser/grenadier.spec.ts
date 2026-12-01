import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Point } from "../../packages/shared/src";
import { exploreBattlefield } from "./fog";

const engineUrl = `/@fs/${fileURLToPath(new URL("../../packages/simulation/src/index.ts", import.meta.url)).replaceAll("\\", "/")}`;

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

test("produces a Grenadier, orders a native attack in a controlled duel and captures first-throw damage", async ({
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

  // Controlled fixture: keep earned production, but isolate first-shot behavior
  // from a suicidal cross-map pursuit through the normal enemy army (#402).
  const duel = await page.evaluate(
    async ({ id, engine }) => {
      const sessionPath = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ sessionPath
      )) as typeof import("../../apps/web/src/game/session");
      const sim = (await import(
        /* @vite-ignore */ engine
      )) as typeof import("../../packages/simulation/src");
      const s = view.state;
      const unit = s.entities.find((e) => e.id === id)!;
      let pair: { a: Point; b: Point } | undefined;
      for (
        let y = Math.floor(s.map.height / 2) - 6;
        y <= s.map.height / 2;
        y++
      ) {
        for (
          let x = Math.floor(s.map.width / 2) - 6;
          x < s.map.width / 2 + 8;
          x++
        ) {
          const a = { x: x * 1000 + 500, y: y * 1000 + 500 };
          const b = { x: a.x + 2500, y: a.y };
          const points = [a, { x: a.x + 1000, y: a.y }, b];
          const levels = points.map(
            (p) =>
              s.map.elevation?.[
                Math.floor(p.y / 1000) * s.map.width + Math.floor(p.x / 1000)
              ] ?? 0,
          );
          if (
            !pair &&
            points.every((p) =>
              sim.walkable(s, Math.floor(p.x / 1000), Math.floor(p.y / 1000)),
            ) &&
            new Set(levels).size === 1 &&
            s.entities.every(
              (e) =>
                e.id === id ||
                points.every((p) => Math.hypot(e.x - p.x, e.y - p.y) > 10000),
            )
          )
            pair = { a, b };
        }
      }
      if (!pair)
        throw new Error("No isolated, level first-shot fixture found.");
      unit.x = pair.a.x;
      unit.y = pair.a.y;
      unit.movement!.path = [];
      unit.movement!.pathGoal = "";
      unit.movement!.blockedTicks = 0;
      unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      const target = sim.spawnEntity(s, "soldier", 1, pair.b);
      target.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      sim.revealVision(s);
      for (const result of [
        sim.submitCommand(s, {
          type: "stop",
          playerId: 0,
          tick: s.tick,
          entityIds: [id],
        }),
        sim.submitCommand(s, {
          type: "attack",
          playerId: 1,
          tick: s.tick,
          entityIds: [target.id],
          targetId: id,
        }),
      ]) {
        if (!result.ok) throw new Error(result.reason);
      }
      window.__BAC__!.advance(1);
      return { targetId: target.id, at: pair.a };
    },
    { id: grenadier.id, engine: engineUrl },
  );

  // Full exploration is an existing click-targeting fixture, not scouting.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await exploreBattlefield(page);
  await look(page, duel.at);
  const at = await screen(page, grenadier.id);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Grenadier");
  const target = (await entities(page)).find((e) => e.id === duel.targetId)!;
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
  // Release only the produced unit after input is acknowledged. Suppressed
  // counterfire and staged readiness make this a first-shot fixture, not balance.
  await page.evaluate(async (id) => {
    const sessionPath = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ sessionPath
    )) as typeof import("../../apps/web/src/game/session");
    view.state.entities.find((e) => e.id === id)!.weapon!.nextAttack =
      view.state.tick;
  }, grenadier.id);
  // Observe every tick in the page; transfer state only for the first throw.
  const firstThrow = await page.evaluate((grenadierId) => {
    const game = window.__BAC__!;
    for (let tick = 0; tick < 1200; tick++) {
      const health = game
        .snapshot()
        .state.entities.map((e) => [e.id, e.health] as const);
      game.advance(1);
      const now = game.snapshot().state;
      const shot = now.events.find(
        (e) => e.type === "shot" && e.entityId === grenadierId,
      );
      if (shot)
        return { throwTick: shot.tick, shot, health, after: now.entities };
    }
    return null;
  }, grenadier.id);
  expect(firstThrow).not.toBeNull();
  expect(firstThrow!.throwTick).toBeGreaterThanOrEqual(0);
  expect(firstThrow!.shot.hit?.targetId).toBe(target.id);
  const health = new Map(firstThrow!.health);

  // Damage resolved on the throw: the target and no blue unit lost health to
  // it. (Other red fire may hit blue units on the same tick, so only the
  // grenadier's target and red units are compared.)
  const after = firstThrow!.after as unknown as Entity[];
  const hurt = after.filter(
    (e) => e.owner === 1 && e.health < (health.get(e.id) ?? e.health),
  );
  expect(hurt.map((e) => e.id)).toContain(target.id);

  // Hold the throw tick and use the native minimap to place the target above
  // the pause panel. These raw paused captures do not establish natural travel.
  const struck = after.find((e) => e.id === target.id) ?? target;
  await look(page, { x: struck.x - 9000, y: struck.y + 5000 });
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
